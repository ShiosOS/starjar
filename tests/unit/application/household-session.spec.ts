import { describe, expect, it } from "vitest";
import type { PlatformInfoPort } from "../../../src/application/device/browser-ports";
import type {
  HouseholdClientPort,
  InitializeHouseholdRequest,
  UpdateHouseholdProfileRequest,
} from "../../../src/application/household/household-client-port";
import { createHouseholdSessionService } from "../../../src/application/household/household-session";
import type { HouseholdStateDto } from "../../../src/application/household/use-cases";
import type { KeyStorePort } from "../../../src/application/privacy/crypto-port";
import {
  DEFAULT_HOUSEHOLD_PROFILE,
  type HouseholdSnapshot,
} from "../../../src/domain/household/household";
import type { AuthenticatedPartner } from "../../../src/domain/household/partner-slot";
import { encodeRecoveryKey, formatQrPayload } from "../../../src/domain/privacy/recovery-key";
import { DomainError } from "../../../src/domain/shared/errors";
import { createWebCryptoCipher } from "../../../src/infrastructure/crypto/web-crypto-cipher";

function createInMemoryKeyStore(): KeyStorePort {
  const keys = new Map<string, Uint8Array>();
  return {
    loadKey(scope: string): Promise<Uint8Array | null> {
      const value = keys.get(scope);
      return Promise.resolve(value === undefined ? null : new Uint8Array(value));
    },
    saveKey(scope: string, rawKey: Uint8Array): Promise<void> {
      keys.set(scope, new Uint8Array(rawKey));
      return Promise.resolve();
    },
    clearKey(scope: string): Promise<void> {
      keys.delete(scope);
      return Promise.resolve();
    },
  };
}

function createInMemoryHouseholdClient(): HouseholdClientPort {
  let snapshot: HouseholdSnapshot | null = null;
  return {
    getState(): Promise<HouseholdStateDto> {
      if (snapshot === null) {
        return Promise.resolve({ initialized: false });
      }
      return Promise.resolve({ initialized: true, household: snapshot });
    },
    initialize(request: InitializeHouseholdRequest): Promise<HouseholdStateDto> {
      snapshot = {
        assignerSlot: request.assignerSlot,
        balance: 0,
        keyFingerprint: request.keyFingerprint,
        encryptedProfile: request.encryptedProfile,
        timezone: request.timezone,
        version: 1,
        updatedAt: 1000,
      };
      return Promise.resolve({ initialized: true, household: snapshot });
    },
    updateProfile(request: UpdateHouseholdProfileRequest): Promise<HouseholdStateDto> {
      if (snapshot === null) {
        throw new Error("Not initialized");
      }
      snapshot = {
        ...snapshot,
        encryptedProfile: request.encryptedProfile,
        timezone: request.timezone ?? snapshot.timezone,
        version: snapshot.version + 1,
        updatedAt: 2000,
      };
      return Promise.resolve({ initialized: true, household: snapshot });
    },
    swapRoles(request) {
      if (snapshot === null) {
        throw new Error("Not initialized");
      }
      snapshot = {
        ...snapshot,
        assignerSlot: snapshot.assignerSlot === "partner_a" ? "partner_b" : "partner_a",
        balance: request.balanceMode === "reset" ? 0 : snapshot.balance,
        version: snapshot.version + 1,
        updatedAt: 3000,
      };
      return Promise.resolve({ household: snapshot, entries: [] });
    },
  };
}

describe("HouseholdSessionService E2EE pairing & profile flow", () => {
  const partnerA: AuthenticatedPartner = { slot: "partner_a", devMode: true };
  const partnerB: AuthenticatedPartner = { slot: "partner_b", devMode: true };
  const platform: PlatformInfoPort = {
    isIosNonStandalone: () => false,
    detectTimezone: () => "America/Los_Angeles",
  };

  it("initializes on Partner A, rejects wrong key on Partner B without saving, and pairs with QR payload", async () => {
    const cipher = createWebCryptoCipher();
    const keyStore = createInMemoryKeyStore();
    const householdClient = createInMemoryHouseholdClient();
    let idSeq = 0;
    const service = createHouseholdSessionService({
      householdClient,
      cipher,
      keyStore,
      platform,
      createId: () => `id-${String(++idSeq)}`,
    });

    expect(await service.load(partnerA)).toEqual({ kind: "uninitialized" });

    const readyA = await service.initialize(partnerA, "partner_a", {
      ...DEFAULT_HOUSEHOLD_PROFILE,
      partnerAName: "Alex",
      partnerBName: "Sam",
      currencyName: "Stars",
      currencyEmoji: "⭐",
    });
    expect(readyA.profile.partnerAName).toBe("Alex");

    const beforePairB = await service.load(partnerB);
    expect(beforePairB.kind).toBe("needs_pairing");
    if (beforePairB.kind !== "needs_pairing") {
      throw new Error("Expected needs_pairing");
    }

    const wrongRecoveryKey = encodeRecoveryKey(cipher.generateRawKey());
    await expect(
      service.pairWithKeyInput(partnerB, beforePairB.household, wrongRecoveryKey),
    ).rejects.toThrow(DomainError);
    expect(await keyStore.loadKey("dev:partner_b")).toBeNull();

    const qrPayload = formatQrPayload(readyA.rawKey);
    const readyB = await service.pairWithKeyInput(partnerB, beforePairB.household, qrPayload);
    expect(readyB.profile.partnerAName).toBe("Alex");
    expect(readyB.profile.partnerBName).toBe("Sam");
    expect(readyB.profile.currencyName).toBe("Stars");

    const reloadedB = await service.load(partnerB);
    expect(reloadedB.kind).toBe("ready");
  });
});
