import { createStore, del, get, set } from "idb-keyval";
import type { KeyStorePort } from "../application/ports";

export function createIndexedDbKeyStore(): KeyStorePort {
  const store = createStore("starjar-keystore", "keys");
  const memoryFallback = new Map<string, Uint8Array>();

  return {
    async loadKey(scope: string): Promise<Uint8Array | null> {
      try {
        const stored = await get<unknown>(scope, store);
        if (stored instanceof Uint8Array && stored.length === 32) {
          return new Uint8Array(stored);
        }
        if (stored === undefined) {
          const cached = memoryFallback.get(scope);
          if (cached !== undefined) {
            return new Uint8Array(cached);
          }
        }
        return null;
      } catch (_error) {
        const cached = memoryFallback.get(scope);
        return cached === undefined ? null : new Uint8Array(cached);
      }
    },

    async saveKey(scope: string, rawKey: Uint8Array): Promise<void> {
      const copy = new Uint8Array(rawKey);
      try {
        await set(scope, copy, store);
        memoryFallback.set(scope, copy);
      } catch (_error) {
        memoryFallback.set(scope, copy);
      }
    },

    async clearKey(scope: string): Promise<void> {
      try {
        await del(scope, store);
        memoryFallback.delete(scope);
      } catch (_error) {
        memoryFallback.delete(scope);
      }
    },
  };
}
