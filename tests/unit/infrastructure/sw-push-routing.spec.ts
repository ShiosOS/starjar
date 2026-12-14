import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  parseLiveSyncEvent,
  WS_CLOSE_MEMBERSHIP_REVOKED,
} from "../../../src/shared/contracts/wire-schemas";
import { createWebCryptoCipher } from "../../../src/client/adapters/web-crypto-cipher";
import { pushPayloadAad } from "../../../src/client/application/workspace-codec";

const SW_PATH = resolve(import.meta.dirname, "../../../public/sw.js");
const SW_SOURCE = readFileSync(SW_PATH, "utf8");

interface ShownNotification {
  readonly title: string;
  readonly options: {
    readonly body: string;
    readonly icon: string;
    readonly badge: string;
    readonly data: { readonly url: string; readonly jarId: string };
  };
}

interface FakeWindowClient {
  url: string;
  readonly navigatedTo: string[];
  focused: boolean;
  navigate(target: string): Promise<void>;
  focus(): Promise<void>;
}

function createFakeIndexedDb(stores: ReadonlyMap<string, ReadonlyMap<string, unknown>>) {
  return {
    open(dbName: string) {
      const request: {
        result: unknown;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
      } = {
        result: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      const dbData = stores.get(dbName);
      const db = {
        objectStoreNames: {
          contains(storeName: string): boolean {
            return dbData !== undefined && (storeName === "keys" || storeName === "prefs");
          },
        },
        createObjectStore(): void {
          return;
        },
        transaction() {
          return {
            objectStore() {
              return {
                get(key: string) {
                  const getReq: {
                    result: unknown;
                    onsuccess: (() => void) | null;
                    onerror: (() => void) | null;
                  } = {
                    result: dbData?.get(key),
                    onsuccess: null,
                    onerror: null,
                  };
                  Promise.resolve()
                    .then(() => {
                      getReq.onsuccess?.();
                    })
                    .catch(() => undefined);
                  return getReq;
                },
              };
            },
          };
        },
      };
      request.result = db;
      Promise.resolve()
        .then(() => {
          request.onsuccess?.();
        })
        .catch(() => undefined);
      return request;
    },
  };
}

function bootServiceWorker(options: {
  readonly keys?: ReadonlyMap<string, Uint8Array>;
  readonly prefs?: ReadonlyMap<string, unknown>;
  readonly windowClients?: readonly FakeWindowClient[];
}) {
  const listeners = new Map<string, (event: unknown) => void>();
  const shown: ShownNotification[] = [];
  const openedWindows: string[] = [];

  const stores = new Map<string, ReadonlyMap<string, unknown>>([
    ["starjar-keystore", options.keys ?? new Map<string, Uint8Array>()],
    ["starjar-device-prefs", options.prefs ?? new Map<string, unknown>()],
  ]);

  const selfScope: Record<string, unknown> = {
    location: { origin: "https://starjar.test" },
    addEventListener(type: string, listener: (event: unknown) => void) {
      listeners.set(type, listener);
    },
    skipWaiting: () => Promise.resolve(),
    registration: {
      showNotification(title: string, notifOptions: ShownNotification["options"]): Promise<void> {
        shown.push({ title, options: notifOptions });
        return Promise.resolve();
      },
    },
    clients: {
      claim: () => Promise.resolve(),
      matchAll: () => Promise.resolve([...(options.windowClients ?? [])]),
      openWindow(url: string) {
        openedWindows.push(url);
        return Promise.resolve();
      },
    },
  };
  selfScope["self"] = selfScope;

  const context = vm.createContext({
    ...selfScope,
    indexedDB: createFakeIndexedDb(stores),
    crypto: globalThis.crypto,
    atob: globalThis.atob,
    URL: globalThis.URL,
    TextEncoder: globalThis.TextEncoder,
    TextDecoder: globalThis.TextDecoder,
    Uint8Array: globalThis.Uint8Array,
    Response: globalThis.Response,
    Promise: globalThis.Promise,
  });

  vm.runInContext(SW_SOURCE, context);

  return {
    shown,
    openedWindows,
    async dispatchPush(payload: unknown): Promise<void> {
      const handler = listeners.get("push");
      if (handler === undefined) {
        throw new Error("push handler not registered");
      }
      const pending: Promise<unknown>[] = [];
      handler({
        data: {
          json: () => payload,
        },
        waitUntil(promise: Promise<unknown>) {
          pending.push(promise);
        },
      });
      await Promise.all(pending);
    },
    async dispatchNotificationClick(data: { readonly url?: string; readonly jarId?: string }) {
      const handler = listeners.get("notificationclick");
      if (handler === undefined) {
        throw new Error("notificationclick handler not registered");
      }
      const pending: Promise<unknown>[] = [];
      let closed = false;
      handler({
        notification: {
          data,
          close() {
            closed = true;
          },
        },
        waitUntil(promise: Promise<unknown>) {
          pending.push(promise);
        },
      });
      await Promise.all(pending);
      return { closed };
    },
  };
}

describe("Service Worker per-Jar push decryption and deep-link routing (#66)", () => {
  const cipher = createWebCryptoCipher();

  it("decrypts non-primary Jar push envelopes with jar:<jarId> key + Jar-scoped AAD and attaches ?jar=<jarId>", async () => {
    const charlieKey = cipher.generateRawKey();
    const eventId = "evt-charlie-1";
    const envelope = await cipher.encryptJson(charlieKey, pushPayloadAad(eventId, "jar-charlie"), {
      title: "⭐ +20 Stars",
      body: "Homework approved!",
      url: "/",
    });

    const sw = bootServiceWorker({
      keys: new Map<string, Uint8Array>([["jar:jar-charlie", charlieKey]]),
    });

    await sw.dispatchPush({
      v: 1,
      jarId: "jar-charlie",
      eventId,
      envelope,
    });

    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0]?.title).toBe("⭐ +20 Stars");
    expect(sw.shown[0]?.options.body).toBe("Homework approved!");
    expect(sw.shown[0]?.options.data).toEqual({
      url: "/?jar=jar-charlie",
      jarId: "jar-charlie",
    });
  });

  it("does not fall back to household-key for non-primary Jars and still routes click to /?jar=<jarId>", async () => {
    const primaryKey = cipher.generateRawKey();
    const charlieKey = cipher.generateRawKey();
    const eventId = "evt-charlie-locked";
    const envelope = await cipher.encryptJson(charlieKey, pushPayloadAad(eventId, "jar-charlie"), {
      title: "Secret Charlie Alert",
      body: "Should stay hidden when key is absent",
      url: "/",
    });

    const sw = bootServiceWorker({
      keys: new Map<string, Uint8Array>([["household-key", primaryKey]]),
    });

    await sw.dispatchPush({
      v: 1,
      jarId: "jar-charlie",
      eventId,
      envelope,
    });

    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0]?.title).toBe("Starjar");
    expect(sw.shown[0]?.options.body).toBe("New update available");
    expect(sw.shown[0]?.options.data).toEqual({
      url: "/?jar=jar-charlie",
      jarId: "jar-charlie",
    });
  });

  it("decrypts primary Jar push using legacy household-key fallback and navigates/opens /?jar=<jarId> on click", async () => {
    const primaryKey = cipher.generateRawKey();
    const eventId = "evt-primary-1";
    const envelope = await cipher.encryptJson(primaryKey, pushPayloadAad(eventId, "jar-primary"), {
      title: "Reward Redeemed",
      body: "Movie Night",
      url: "/",
    });

    const existingClient: FakeWindowClient = {
      url: "https://starjar.test/",
      navigatedTo: [],
      focused: false,
      navigate(target: string) {
        this.navigatedTo.push(target);
        this.url = target;
        return Promise.resolve();
      },
      focus() {
        this.focused = true;
        return Promise.resolve();
      },
    };

    const sw = bootServiceWorker({
      keys: new Map<string, Uint8Array>([["household-key", primaryKey]]),
      windowClients: [existingClient],
    });

    await sw.dispatchPush({
      v: 1,
      jarId: "jar-primary",
      eventId,
      envelope,
    });

    expect(sw.shown[0]?.title).toBe("Reward Redeemed");
    expect(sw.shown[0]?.options.body).toBe("Movie Night");
    expect(sw.shown[0]?.options.data).toEqual({
      url: "/?jar=jar-primary",
      jarId: "jar-primary",
    });

    const clickResult = await sw.dispatchNotificationClick({
      url: "/?jar=jar-charlie",
      jarId: "jar-charlie",
    });
    expect(clickResult.closed).toBe(true);
    expect(existingClient.navigatedTo).toEqual(["https://starjar.test/?jar=jar-charlie"]);
    expect(existingClient.focused).toBe(true);

    const swNoClients = bootServiceWorker({ windowClients: [] });
    await swNoClients.dispatchNotificationClick({
      url: "/",
      jarId: "jar-charlie",
    });
    expect(swNoClients.openedWindows).toEqual(["https://starjar.test/?jar=jar-charlie"]);
  });

  it("rejects cross-origin and malformed notificationclick URLs even when jarId is absent", async () => {
    const swCrossOrigin = bootServiceWorker({ windowClients: [] });
    await swCrossOrigin.dispatchNotificationClick({
      url: "https://evil.example/phish",
    });
    expect(swCrossOrigin.openedWindows).toEqual(["https://starjar.test/"]);

    const swMalformed = bootServiceWorker({ windowClients: [] });
    await swMalformed.dispatchNotificationClick({
      url: "http://[invalid",
    });
    expect(swMalformed.openedWindows).toEqual(["https://starjar.test/"]);
  });

  it("decrypts secondary Jar push envelopes using dev-mode keystore scopes", async () => {
    const charlieKey = cipher.generateRawKey();
    const eventId = "evt-charlie-dev-1";
    const envelope = await cipher.encryptJson(charlieKey, pushPayloadAad(eventId, "jar-charlie"), {
      title: "⭐ +10 Stars",
      body: "Dev mode alert",
      url: "/",
    });

    const sw = bootServiceWorker({
      keys: new Map<string, Uint8Array>([["dev:member_a:jar:jar-charlie", charlieKey]]),
    });

    await sw.dispatchPush({
      v: 1,
      jarId: "jar-charlie",
      eventId,
      envelope,
    });

    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0]?.title).toBe("⭐ +10 Stars");
    expect(sw.shown[0]?.options.body).toBe("Dev mode alert");
  });
});

describe("WebSocket live-sync event parsing (#66)", () => {
  it("parses jar_updated, membership_updated, and legacy state_updated frames and rejects invalid payloads", () => {
    expect(WS_CLOSE_MEMBERSHIP_REVOKED).toBe(4003);
    expect(
      parseLiveSyncEvent(JSON.stringify({ type: "jar_updated", jarId: "jar-charlie", version: 7 })),
    ).toEqual({
      type: "jar_updated",
      jarId: "jar-charlie",
      version: 7,
    });
    expect(parseLiveSyncEvent(JSON.stringify({ type: "membership_updated" }))).toEqual({
      type: "membership_updated",
    });
    expect(parseLiveSyncEvent(JSON.stringify({ type: "state_updated", version: 3 }))).toEqual({
      type: "state_updated",
      version: 3,
    });
    expect(
      parseLiveSyncEvent(
        JSON.stringify({ type: "state_updated", version: 4, jarId: "jar-primary" }),
      ),
    ).toEqual({
      type: "state_updated",
      version: 4,
      jarId: "jar-primary",
    });
    expect(parseLiveSyncEvent(JSON.stringify({ type: "jar_updated", jarId: "", version: 1 }))).toBe(
      null,
    );
    expect(parseLiveSyncEvent("not-json")).toBe(null);
    expect(parseLiveSyncEvent(JSON.stringify({ type: "unknown" }))).toBe(null);
  });
});
