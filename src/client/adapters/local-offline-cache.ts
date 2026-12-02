import { createStore, del, get, set } from "idb-keyval";
import * as v from "valibot";
import type { CipherPort, OfflineCachePort, OfflineWorkspaceSnapshot } from "../application/ports";
import type { AuthenticatedMember } from "../../shared/domain/household/member-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import {
  authenticatedMemberSchema,
  cipherEnvelopeSchema,
} from "../../shared/contracts/wire-schemas";

const LAST_MEMBER_STORAGE_KEY = "starjar:last-member";
const ACTIVE_JAR_STORAGE_KEY = "starjar:active-jar";

function isOfflineSnapshot(value: unknown): value is OfflineWorkspaceSnapshot {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    "member" in value &&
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
  const store = createStore("starjar-offline-cache", "snapshots");
  const memoryFallback = new Map<string, CipherEnvelope>();
  let lastMemberFallback: AuthenticatedMember | null = null;
  let activeJarIdFallback: string | null = null;

  return {
    saveLastMember(member: AuthenticatedMember): void {
      if (typeof window === "undefined") {
        lastMemberFallback = member;
        return;
      }
      try {
        window.localStorage.setItem(LAST_MEMBER_STORAGE_KEY, JSON.stringify(member));
        lastMemberFallback = member;
      } catch (_error) {
        lastMemberFallback = member;
      }
    },

    loadLastMember(): AuthenticatedMember | null {
      if (typeof window === "undefined") {
        return lastMemberFallback;
      }
      try {
        const raw = window.localStorage.getItem(LAST_MEMBER_STORAGE_KEY);
        if (raw === null) {
          return lastMemberFallback;
        }
        const parsed = v.safeParse(authenticatedMemberSchema, JSON.parse(raw));
        return parsed.success ? parsed.output : lastMemberFallback;
      } catch (_error) {
        return lastMemberFallback;
      }
    },

    saveActiveJarId(jarId: string): void {
      const trimmed = jarId.trim();
      if (trimmed.length === 0) {
        return;
      }
      if (typeof window === "undefined") {
        activeJarIdFallback = trimmed;
        return;
      }
      try {
        window.localStorage.setItem(ACTIVE_JAR_STORAGE_KEY, trimmed);
        activeJarIdFallback = trimmed;
      } catch (_error) {
        activeJarIdFallback = trimmed;
      }
    },

    loadActiveJarId(): string | null {
      if (typeof window === "undefined") {
        return activeJarIdFallback;
      }
      try {
        const raw = window.localStorage.getItem(ACTIVE_JAR_STORAGE_KEY);
        if (raw === null || raw.trim().length === 0) {
          return activeJarIdFallback;
        }
        return raw.trim();
      } catch (_error) {
        return activeJarIdFallback;
      }
    },

    async save(
      scope: string,
      rawKey: Uint8Array,
      snapshot: OfflineWorkspaceSnapshot,
    ): Promise<void> {
      const envelope = await cipher.encryptJson(
        rawKey,
        { entity: "household", id: encodeURIComponent(scope), field: "offline_cache" },
        snapshot,
      );
      try {
        await set(scope, envelope, store);
        memoryFallback.set(scope, envelope);
      } catch (_error) {
        memoryFallback.set(scope, envelope);
      }
    },

    async load(scope: string, rawKey: Uint8Array): Promise<OfflineWorkspaceSnapshot | null> {
      let envelope: CipherEnvelope | null = null;
      try {
        const stored = await get<unknown>(scope, store);
        const parsed = v.safeParse(cipherEnvelopeSchema, stored);
        if (parsed.success) {
          envelope = parsed.output;
        } else if (stored === undefined) {
          envelope = memoryFallback.get(scope) ?? null;
        }
      } catch (_error) {
        envelope = memoryFallback.get(scope) ?? null;
      }

      if (envelope === null) {
        return null;
      }

      try {
        const decrypted = await cipher.decryptJson(
          rawKey,
          { entity: "household", id: encodeURIComponent(scope), field: "offline_cache" },
          envelope,
        );
        return isOfflineSnapshot(decrypted) ? decrypted : null;
      } catch (_error) {
        return null;
      }
    },

    async clear(scope: string): Promise<void> {
      try {
        await del(scope, store);
        memoryFallback.delete(scope);
      } catch (_error) {
        memoryFallback.delete(scope);
      }
    },
  };
}
