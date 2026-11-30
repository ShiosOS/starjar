import { describe, expect, it } from "vitest";
import {
  assignerDisplayName,
  DEFAULT_HOUSEHOLD_PROFILE,
  earnerDisplayName,
  Household,
  HOUSEHOLD_PROFILE_LIMITS,
  partnerDisplayName,
  roleLabelForPartner,
  validateHouseholdProfile,
} from "../../../src/shared/domain/household/household";
import { formatAad, type CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../../src/shared/domain/shared/errors";

const SAMPLE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "AAAAAAAAAAAAAAAA",
  ct: "BBBBBBBBBBBBBBBBBBBBBBBB",
};

const UPDATED_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "CCCCCCCCCCCCCCCC",
  ct: "DDDDDDDDDDDDDDDDDDDDDDDD",
};

const SAMPLE_FINGERPRINT = "0123456789abcdef0123456789abcdef";

describe("Household aggregate & AAD formatting", () => {
  it("formats deterministic AAD strings and rejects blank components", () => {
    expect(formatAad({ entity: "household", id: "primary", field: "profile" })).toBe(
      "our-points:v1:household:primary:profile",
    );

    expect(() => formatAad({ entity: "quest", id: "", field: "payload" })).toThrow(DomainError);
    expect(() => formatAad({ entity: "quest", id: "q1", field: "  " })).toThrow(DomainError);
  });

  it("initializes a household with Assigner/Earner roles and balance 0", () => {
    const household = Household.initialize({
      assignerSlot: "partner_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "America/Los_Angeles",
      nowMs: 1_700_000_000_000,
    });

    expect(household.roleFor("partner_a")).toBe("assigner");
    expect(household.roleFor("partner_b")).toBe("earner");
    expect(household.toSnapshot()).toEqual({
      assignerSlot: "partner_a",
      balance: 0,
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "America/Los_Angeles",
      version: 1,
      updatedAt: 1_700_000_000_000,
    });
  });

  it("allows only the Assigner to update encrypted profile metadata", () => {
    const household = Household.initialize({
      assignerSlot: "partner_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    expect(() => {
      household.updateProfile("partner_b", UPDATED_ENVELOPE, "America/New_York", 2000);
    }).toThrow(DomainError);

    household.updateProfile("partner_a", UPDATED_ENVELOPE, "America/New_York", 2000);
    const snapshot = household.toSnapshot();
    expect(snapshot.encryptedProfile).toEqual(UPDATED_ENVELOPE);
    expect(snapshot.timezone).toBe("America/New_York");
    expect(snapshot.version).toBe(2);
    expect(snapshot.updatedAt).toBe(2000);
  });

  it("validates and trims household profile display labels", () => {
    const valid = validateHouseholdProfile({
      ...DEFAULT_HOUSEHOLD_PROFILE,
      partnerAName: "  Alex  ",
      currencyName: " Stars ",
    });
    expect(valid.partnerAName).toBe("Alex");
    expect(valid.currencyName).toBe("Stars");

    expect(() =>
      validateHouseholdProfile({
        ...DEFAULT_HOUSEHOLD_PROFILE,
        currencyName: "   ",
      }),
    ).toThrow(DomainError);
  });

  it("flips roles and preserves balance when the Assigner swaps with keep mode", () => {
    const household = Household.initialize({
      assignerSlot: "partner_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });
    household.adjustPoints({
      actor: "partner_a",
      kind: "bonus",
      amount: 40,
      entryId: "entry-1",
      encryptedMeta: null,
      nowMs: 1500,
    });

    const entries = household.swapRoles({
      actor: "partner_a",
      balanceMode: "keep",
      resetEntryId: "unused-reset",
      swapEntryId: "swap-1",
      nowMs: 2000,
    });

    expect(household.roleFor("partner_b")).toBe("assigner");
    expect(household.roleFor("partner_a")).toBe("earner");
    expect(household.toSnapshot().balance).toBe(40);
    expect(household.toSnapshot().version).toBe(3);
    expect(entries).toEqual([
      {
        id: "swap-1",
        entryType: "role_swapped",
        delta: 0,
        balanceAfter: 40,
        actorSlot: "partner_a",
        refId: null,
        encryptedMeta: null,
        createdAt: 2000,
      },
    ]);
  });

  it("resets positive or negative balance to 0 and logs both balance_reset and role_swapped", () => {
    const household = Household.initialize({
      assignerSlot: "partner_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });
    household.adjustPoints({
      actor: "partner_a",
      kind: "bonus",
      amount: 40,
      entryId: "entry-1",
      encryptedMeta: null,
      nowMs: 1500,
    });

    const resetFromPositive = household.swapRoles({
      actor: "partner_a",
      balanceMode: "reset",
      resetEntryId: "reset-1",
      swapEntryId: "swap-1",
      nowMs: 2000,
    });

    expect(household.roleFor("partner_b")).toBe("assigner");
    expect(household.toSnapshot().balance).toBe(0);
    expect(resetFromPositive).toEqual([
      {
        id: "reset-1",
        entryType: "balance_reset",
        delta: -40,
        balanceAfter: 0,
        actorSlot: "partner_a",
        refId: null,
        encryptedMeta: null,
        createdAt: 2000,
      },
      {
        id: "swap-1",
        entryType: "role_swapped",
        delta: 0,
        balanceAfter: 0,
        actorSlot: "partner_a",
        refId: null,
        encryptedMeta: null,
        createdAt: 2000,
      },
    ]);

    household.adjustPoints({
      actor: "partner_b",
      kind: "deduction",
      amount: 15,
      entryId: "entry-2",
      encryptedMeta: null,
      nowMs: 2500,
    });

    const resetFromDebt = household.swapRoles({
      actor: "partner_b",
      balanceMode: "reset",
      resetEntryId: "reset-2",
      swapEntryId: "swap-2",
      nowMs: 3000,
    });
    expect(household.roleFor("partner_a")).toBe("assigner");
    expect(household.toSnapshot().balance).toBe(0);
    expect(resetFromDebt[0]?.entryType).toBe("balance_reset");
    expect(resetFromDebt[0]?.delta).toBe(15);
    expect(resetFromDebt[1]?.entryType).toBe("role_swapped");

    const resetFromZero = household.swapRoles({
      actor: "partner_a",
      balanceMode: "reset",
      resetEntryId: "reset-3",
      swapEntryId: "swap-3",
      nowMs: 3500,
    });
    expect(resetFromZero).toHaveLength(1);
    expect(resetFromZero[0]?.entryType).toBe("role_swapped");
  });

  it("rejects role swap attempts initiated by the Earner with UNAUTHORIZED_ROLE", () => {
    const household = Household.initialize({
      assignerSlot: "partner_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    expect(() =>
      household.swapRoles({
        actor: "partner_b",
        balanceMode: "keep",
        resetEntryId: "reset-denied",
        swapEntryId: "swap-denied",
        nowMs: 2000,
      }),
    ).toThrow(DomainError);
    expect(household.roleFor("partner_a")).toBe("assigner");
  });

  it("resolves partner display names, role labels, and enforces exported profile length limits", () => {
    const profile = {
      partnerAName: "Alex",
      partnerBName: "Sam",
      assignerRoleLabel: "Guide",
      earnerRoleLabel: "Star",
      currencyName: "Stars",
      currencyEmoji: "⭐",
    };

    expect(partnerDisplayName(profile, "partner_a")).toBe("Alex");
    expect(partnerDisplayName(profile, "partner_b")).toBe("Sam");
    expect(assignerDisplayName(profile, "partner_b")).toBe("Sam");
    expect(earnerDisplayName(profile, "partner_b")).toBe("Alex");
    expect(roleLabelForPartner(profile, "partner_b", "partner_b")).toBe("Guide");
    expect(roleLabelForPartner(profile, "partner_b", "partner_a")).toBe("Star");

    expect(() =>
      validateHouseholdProfile({
        ...profile,
        partnerAName: "a".repeat(HOUSEHOLD_PROFILE_LIMITS.partnerAName + 1),
      }),
    ).toThrow(DomainError);
  });
});
