import { createStore, del, get, set } from "idb-keyval";
import { PRIMARY_JAR_ID } from "../../shared/domain/jars/jar";
import type { KeyStorePort } from "../application/ports";

const LEGACY_PRIMARY_KEY_SCOPE = "household-key";
const DEV_PRIMARY_JAR_PATTERN = new RegExp(`^dev:([^:]+):jar:${PRIMARY_JAR_ID}$`);

function legacyAliasForScope(scope: string): string | null {
  if (scope === `jar:${PRIMARY_JAR_ID}`) {
    return LEGACY_PRIMARY_KEY_SCOPE;
  }
  const match = DEV_PRIMARY_JAR_PATTERN.exec(scope);
  return match?.[1] !== undefined ? `dev:${match[1]}` : null;
}

export function createIndexedDbKeyStore(): KeyStorePort {
  const store = createStore("starjar-keystore", "keys");
  const memoryFallback = new Map<string, Uint8Array>();

  async function readExact(scope: string): Promise<Uint8Array | null> {
    try {
      const stored = await get<unknown>(scope, store);
      if (stored instanceof Uint8Array && stored.length === 32) {
        return new Uint8Array(stored);
      }
      return null;
    } catch (_error) {
      const cached = memoryFallback.get(scope);
      return cached === undefined ? null : new Uint8Array(cached);
    }
  }

  return {
    async loadKey(scope: string): Promise<Uint8Array | null> {
      const direct = await readExact(scope);
      if (direct !== null) {
        return direct;
      }
      const legacyScope = legacyAliasForScope(scope);
      if (legacyScope === null) {
        return null;
      }
      return readExact(legacyScope);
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
      const legacyScope = legacyAliasForScope(scope);
      if (legacyScope !== null) {
        try {
          await del(legacyScope, store);
          memoryFallback.delete(legacyScope);
        } catch (_error) {
          memoryFallback.delete(legacyScope);
        }
      }
    },
  };
}
