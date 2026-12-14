import type {
  BrowserNotificationPermission,
  BrowserPushPort,
  BrowserPushSubscriptionKeys,
} from "../application/ports";

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const remainder = padded.length % 4;
  const normalized = remainder === 0 ? padded : padded + "=".repeat(4 - remainder);
  const binary = atob(normalized);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function extractSubscriptionKeys(sub: PushSubscription): BrowserPushSubscriptionKeys | null {
  const p256dhBuf = sub.getKey("p256dh");
  const authBuf = sub.getKey("auth");
  if (p256dhBuf === null || authBuf === null) {
    return null;
  }
  return {
    endpoint: sub.endpoint,
    p256dh: arrayBufferToBase64Url(p256dhBuf),
    auth: arrayBufferToBase64Url(authBuf),
  };
}

export function createBrowserPushManager(): BrowserPushPort {
  let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

  function ensureRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return Promise.resolve(null);
    }
    registrationPromise ??= navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      registrationPromise = null;
      return null;
    });
    return registrationPromise;
  }

  return {
    isSupported(): boolean {
      return (
        typeof window !== "undefined" &&
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window
      );
    },

    getPermission(): BrowserNotificationPermission {
      if (typeof window === "undefined" || !("Notification" in window)) {
        return "unsupported";
      }
      return Notification.permission;
    },

    async registerServiceWorker(): Promise<void> {
      await ensureRegistration();
    },

    subscribeToUpdates(onUpdateAvailable: () => void): () => void {
      if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
        return () => undefined;
      }
      let active = true;
      let attachedReg: ServiceWorkerRegistration | null = null;

      function notifyIfWaiting(reg: ServiceWorkerRegistration): void {
        if (!active) {
          return;
        }
        if (reg.waiting !== null && navigator.serviceWorker.controller !== null) {
          onUpdateAvailable();
        }
      }

      function handleUpdateFound(): void {
        if (attachedReg === null) {
          return;
        }
        const installing = attachedReg.installing;
        if (installing === null) {
          return;
        }
        installing.addEventListener("statechange", () => {
          if (attachedReg !== null && installing.state === "installed") {
            notifyIfWaiting(attachedReg);
          }
        });
      }

      void ensureRegistration().then((reg) => {
        if (!active || reg === null) {
          return;
        }
        attachedReg = reg;
        notifyIfWaiting(reg);
        reg.addEventListener("updatefound", handleUpdateFound);
      });

      return () => {
        active = false;
        if (attachedReg !== null) {
          attachedReg.removeEventListener("updatefound", handleUpdateFound);
        }
      };
    },

    async applyUpdate(): Promise<void> {
      if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
        return;
      }
      const reg = await ensureRegistration();
      if (reg?.waiting === undefined || reg.waiting === null) {
        if (typeof window !== "undefined") {
          window.location.reload();
        }
        return;
      }
      const reloadOnce = (): void => {
        if (typeof window !== "undefined") {
          window.location.reload();
        }
      };
      navigator.serviceWorker.addEventListener("controllerchange", reloadOnce, { once: true });
      reg.waiting.postMessage({ type: "SKIP_WAITING" });
    },

    async getCurrentSubscription(): Promise<BrowserPushSubscriptionKeys | null> {
      if (!this.isSupported()) {
        return null;
      }
      const reg = await ensureRegistration();
      if (reg === null) {
        return null;
      }
      const existing = await reg.pushManager.getSubscription();
      return existing === null ? null : extractSubscriptionKeys(existing);
    },

    async subscribe(vapidPublicKey: string): Promise<BrowserPushSubscriptionKeys> {
      if (!this.isSupported()) {
        throw new Error("Push notifications are not supported in this browser.");
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        throw new Error("Notification permission was not granted.");
      }
      const reg = await ensureRegistration();
      if (reg === null) {
        throw new Error("Background alerts could not start in this browser.");
      }
      const existing = await reg.pushManager.getSubscription();
      const subscription =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToUint8Array(vapidPublicKey),
        }));
      const keys = extractSubscriptionKeys(subscription);
      if (keys === null) {
        throw new Error("Browser could not finish setting up notifications.");
      }
      return keys;
    },

    async unsubscribe(): Promise<string | null> {
      if (!this.isSupported()) {
        return null;
      }
      const reg = await ensureRegistration();
      if (reg === null) {
        return null;
      }
      const existing = await reg.pushManager.getSubscription();
      if (existing === null) {
        return null;
      }
      const endpoint = existing.endpoint;
      await existing.unsubscribe();
      return endpoint;
    },
  };
}
