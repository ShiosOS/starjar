/* Starjar Service Worker: local AES-256-GCM push decryption + per-device Discreet Mode fallback */

const KEYSTORE_DB = "starjar-keystore";
const KEYSTORE_STORE = "keys";
const PREFS_DB = "starjar-device-prefs";
const PREFS_STORE = "prefs";
const DISCREET_KEY = "discreet-mode";
const DEFAULT_DISCREET = {
  enabled: false,
  coverTitle: "Starjar",
  coverBody: "New update available",
};

function openStore(dbName, storeName) {
  return new Promise((resolve) => {
    const request = indexedDB.open(dbName);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function readIdbValue(dbName, storeName, key) {
  const db = await openStore(dbName, storeName);
  if (!db) {
    return null;
  }
  if (!db.objectStoreNames.contains(storeName)) {
    db.close();
    return null;
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        db.close();
      } catch {}
      resolve(value);
    };
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => finish(req.result ?? null);
      req.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

function fromBase64Url(segment) {
  const padded = String(segment).replace(/-/g, "+").replace(/_/g, "/");
  const remainder = padded.length % 4;
  if (remainder === 1) {
    throw new Error("Invalid Base64URL encoding");
  }
  const normalized = remainder === 0 ? padded : padded + "=".repeat(4 - remainder);
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function loadDiscreetConfig() {
  const stored = await readIdbValue(PREFS_DB, PREFS_STORE, DISCREET_KEY);
  if (
    stored &&
    typeof stored === "object" &&
    typeof stored.enabled === "boolean" &&
    typeof stored.coverTitle === "string" &&
    typeof stored.coverBody === "string"
  ) {
    return stored;
  }
  return DEFAULT_DISCREET;
}

const PRIMARY_JAR_ID = "jar-primary";

function resolveJarId(raw) {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return PRIMARY_JAR_ID;
}

function resolveSameOriginUrl(rawUrl, fallback = "/") {
  try {
    const candidate = typeof rawUrl === "string" && rawUrl.length > 0 ? rawUrl : fallback;
    const resolved = new URL(candidate, self.location.origin);
    if (resolved.origin !== self.location.origin) {
      return fallback;
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return fallback;
  }
}

function buildJarUrl(baseUrl, jarId) {
  const safePath = resolveSameOriginUrl(baseUrl, "/");
  const resolved = new URL(safePath, self.location.origin);
  resolved.searchParams.set("jar", jarId);
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

async function loadJarKeyCandidates(jarId) {
  const scopes = [
    `jar:${jarId}`,
    `dev:member_a:jar:${jarId}`,
    `dev:member_b:jar:${jarId}`,
    ...(jarId === PRIMARY_JAR_ID ? ["household-key", "dev:member_a", "dev:member_b"] : []),
  ];
  const keys = [];
  for (const scope of scopes) {
    const candidate = await readIdbValue(KEYSTORE_DB, KEYSTORE_STORE, scope);
    if (candidate instanceof Uint8Array && candidate.length === 32) {
      keys.push(candidate);
    }
  }
  return keys;
}

async function tryDecryptPushPayload(rawKey, jarId, eventId, envelope) {
  if (!rawKey || !eventId || !envelope || envelope.v !== 1) {
    return null;
  }
  try {
    const cryptoKey = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, [
      "decrypt",
    ]);
    const iv = fromBase64Url(envelope.iv);
    const ciphertext = fromBase64Url(envelope.ct);
    const aadText =
      jarId !== PRIMARY_JAR_ID
        ? `starjar:v1:jar:${jarId}:push:${eventId}:payload`
        : `starjar:v1:push:${eventId}:payload`;
    const aad = new TextEncoder().encode(aadText);
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: aad },
      cryptoKey,
      ciphertext,
    );
    const parsed = JSON.parse(new TextDecoder().decode(new Uint8Array(plaintext)));
    if (parsed && typeof parsed.title === "string" && typeof parsed.body === "string") {
      return {
        title: parsed.title,
        body: parsed.body,
        url: typeof parsed.url === "string" ? parsed.url : "/",
      };
    }
    return null;
  } catch {
    return null;
  }
}

const APP_SHELL_CACHE = "starjar-shell-v2";

self.addEventListener("install", () => {
  // Wait for user reload prompt when replacing an active Service Worker.
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    void self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name !== APP_SHELL_CACHE).map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(APP_SHELL_CACHE);
      try {
        const response = await fetch(request);
        if (response.ok && response.type === "basic") {
          void cache.put(request, response.clone());
        }
        return response;
      } catch {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        if (request.mode === "navigate") {
          const fallback = await cache.match("/");
          if (fallback) {
            return fallback;
          }
        }
        return new Response("Offline", { status: 503, statusText: "Offline" });
      }
    })(),
  );
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      const discreet = await loadDiscreetConfig();
      let displayTitle = discreet.coverTitle;
      let displayBody = discreet.coverBody;
      let targetUrl = "/";
      let jarId = PRIMARY_JAR_ID;

      let payload = null;
      if (event.data) {
        try {
          payload = event.data.json();
          jarId = resolveJarId(payload?.jarId);
        } catch {
          payload = null;
        }
      }

      if (!discreet.enabled && payload !== null) {
        try {
          const keyCandidates = await loadJarKeyCandidates(jarId);
          for (const rawKey of keyCandidates) {
            const decrypted = await tryDecryptPushPayload(
              rawKey,
              jarId,
              payload?.eventId,
              payload?.envelope,
            );
            if (decrypted !== null) {
              displayTitle = decrypted.title;
              displayBody = decrypted.body;
              targetUrl = decrypted.url;
              break;
            }
          }
        } catch {
          // Fall back cleanly to discreet cover text; iOS requires showNotification() on every push.
        }
      }

      const resolvedUrl = buildJarUrl(targetUrl, jarId);

      await self.registration.showNotification(displayTitle, {
        body: displayBody,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url: resolvedUrl, jarId },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl =
    typeof event.notification?.data?.url === "string" ? event.notification.data.url : "/";
  const rawJarId =
    typeof event.notification?.data?.jarId === "string" ? event.notification.data.jarId : null;
  const safeUrl = resolveSameOriginUrl(rawUrl, "/");
  const targetUrl = rawJarId !== null ? buildJarUrl(safeUrl, resolveJarId(rawJarId)) : safeUrl;
  event.waitUntil(
    (async () => {
      const resolvedTarget = new URL(targetUrl, self.location.origin).href;
      const allClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of allClients) {
        if ("focus" in client) {
          if (
            "navigate" in client &&
            typeof client.navigate === "function" &&
            client.url !== resolvedTarget
          ) {
            try {
              await client.navigate(resolvedTarget);
            } catch {}
          }
          await client.focus();
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(resolvedTarget);
      }
    })(),
  );
});
