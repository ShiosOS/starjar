import { createStore, del, get, set } from "idb-keyval";
import * as v from "valibot";
import type {
  OfflineCachePort,
  OfflineWorkspaceSnapshot,
} from "../../application/device/device-ports";
import type { CipherPort } from "../../application/privacy/crypto-port";
import type { AuthenticatedPartner } from "../../domain/household/partner-slot";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";

const LAST_PARTNER_STORAGE_KEY = "our-points:last-partner";

const lastPartnerSchema: v.GenericSchema<AuthenticatedPartner> = v.object({
  slot: v.picklist(["partner_a", "partner_b"]),
  devMode: v.boolean(),
});

const storedEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.string(),
  ct: v.string(),
});

function isOfflineSnapshot(value: unknown): value is OfflineWorkspaceSnapshot {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    "partner" in value &&
    "household" in value &&
    "profile" in value &&
    "quests" in value &&
    "rewards" in value &&
    "redemptions" in value &&
    "activity" in value &&
    "cachedAt" in value
  );
}

export function createLocalOfflineCache(cipher: CipherPort): OfflineCachePort {
  const store = createStore("our-points-offline-cache", "snapshots");
  const memoryFallback = new Map<string, CipherEnvelope>();

  return {
    saveLastPartner(partner: AuthenticatedPartner): void {
      if (typeof window === "undefined") {
        return;
      }
      try {
        window.localStorage.setItem(LAST_PARTNER_STORAGE_KEY, JSON.stringify(partner));
      } catch {
        return;
      }
    },

    loadLastPartner(): AuthenticatedPartner | null {
      if (typeof window === "undefined") {
        return null;
      }
      try {
        const raw = window.localStorage.getItem(LAST_PARTNER_STORAGE_KEY);
        if (raw === null) {
          return null;
        }
        const parsed = v.safeParse(lastPartnerSchema, JSON.parse(raw));
        return parsed.success ? parsed.output : null;
      } catch {
        return null;
      }
    },

    async save(
      scope: string,
      rawKey: Uint8Array,
      snapshot: OfflineWorkspaceSnapshot,
    ): Promise<void> {
      const envelope = await cipher.encryptJson(
        rawKey,
        { entity: "household", id: scope, field: "offline_cache" },
        snapshot,
      );
      memoryFallback.set(scope, envelope);
      try {
        await set(scope, envelope, store);
      } catch {
        return;
      }
    },

    async load(scope: string, rawKey: Uint8Array): Promise<OfflineWorkspaceSnapshot | null> {
      let envelope: CipherEnvelope | null = null;
      try {
        const stored = await get<unknown>(scope, store);
        const parsed = v.safeParse(storedEnvelopeSchema, stored);
        if (parsed.success) {
          envelope = parsed.output;
        }
      } catch {
        envelope = memoryFallback.get(scope) ?? null;
      }

      if (envelope === null) {
        return null;
      }

      try {
        const decrypted = await cipher.decryptJson(
          rawKey,
          { entity: "household", id: scope, field: "offline_cache" },
          envelope,
        );
        return isOfflineSnapshot(decrypted) ? decrypted : null;
      } catch {
        return null;
      }
    },

    async clear(scope: string): Promise<void> {
      memoryFallback.delete(scope);
      try {
        await del(scope, store);
      } catch {
        return;
      }
    },
  };
}
