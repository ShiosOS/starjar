import { describe, expect, it } from "vitest";
import {
  assignerDisplayName,
  DEFAULT_HOUSEHOLD_PROFILE,
  DEFAULT_QUICK_NOTE_PRESETS,
  earnerDisplayName,
  Household,
  HOUSEHOLD_PROFILE_LIMITS,
  memberDisplayName,
  resolveQuickNotePresets,
  roleLabelForMember,
  validateHouseholdProfile,
  validateQuickNotePresets,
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
      "starjar:v1:household:primary:profile",
    );
    expect(formatAad({ jarId: "jar-primary", entity: "push", id: "evt-1", field: "payload" })).toBe(
      "starjar:v1:push:evt-1:payload",
    );
    expect(formatAad({ jarId: "jar-kids-1", entity: "push", id: "evt-1", field: "payload" })).toBe(
      "starjar:v1:jar:jar-kids-1:push:evt-1:payload",
    );

    expect(() => formatAad({ entity: "quest", id: "", field: "payload" })).toThrow(DomainError);
    expect(() => formatAad({ entity: "quest", id: "q1", field: "  " })).toThrow(DomainError);
    expect(() => formatAad({ jarId: "  ", entity: "quest", id: "q1", field: "payload" })).toThrow(
      DomainError,
    );
  });

  it("initializes a household with Assigner/Earner roles and balance 0", () => {
    const household = Household.initialize({
      assignerSlot: "member_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "America/Los_Angeles",
      nowMs: 1_700_000_000_000,
    });

    expect(household.roleFor("member_a")).toBe("assigner");
    expect(household.roleFor("member_b")).toBe("earner");
    expect(household.toSnapshot()).toEqual({
      assignerSlot: "member_a",
      balance: 0,
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "America/Los_Angeles",
      pausedAt: null,
      pinnedRewardId: null,
      version: 1,
      updatedAt: 1_700_000_000_000,
    });
  });

  it("allows either member to set/clear pinnedRewardId and clears atomically on matching reward", () => {
    const household = Household.initialize({
      assignerSlot: "member_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    household.setPinnedReward("reward-ice-cream", 2000);
    expect(household.toSnapshot().pinnedRewardId).toBe("reward-ice-cream");
    expect(household.toSnapshot().version).toBe(2);
    expect(household.toSnapshot().updatedAt).toBe(2000);

    household.setPinnedReward("reward-ice-cream", 2500);
    expect(household.toSnapshot().version).toBe(2);

    expect(household.clearPinnedRewardIfMatches("reward-other")).toBe(false);
    expect(household.toSnapshot().pinnedRewardId).toBe("reward-ice-cream");

    expect(household.clearPinnedRewardIfMatches("reward-ice-cream")).toBe(true);
    expect(household.toSnapshot().pinnedRewardId).toBeNull();

    household.setPinnedReward("reward-movie", 3000);
    expect(household.toSnapshot().pinnedRewardId).toBe("reward-movie");
    expect(household.toSnapshot().version).toBe(3);

    household.setPinnedReward(null, 4000);
    expect(household.toSnapshot().pinnedRewardId).toBeNull();
    expect(household.toSnapshot().version).toBe(4);
    expect(household.toSnapshot().updatedAt).toBe(4000);

    expect(() => {
      household.setPinnedReward("   ", 5000);
    }).toThrow(DomainError);
  });

  it("allows only the Assigner to toggle Pause Mode idempotently while preserving original pausedAt", () => {
    const household = Household.initialize({
      assignerSlot: "member_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    expect(() => {
      household.setPaused("member_b", true, 2000);
    }).toThrow(DomainError);

    household.setPaused("member_a", false, 2000);
    expect(household.toSnapshot().pausedAt).toBeNull();
    expect(household.toSnapshot().version).toBe(1);

    household.setPaused("member_a", true, 3000);
    expect(household.toSnapshot().pausedAt).toBe(3000);
    expect(household.toSnapshot().version).toBe(2);
    expect(household.toSnapshot().updatedAt).toBe(3000);

    household.setPaused("member_a", true, 4000);
    expect(household.toSnapshot().pausedAt).toBe(3000);
    expect(household.toSnapshot().version).toBe(2);

    household.setPaused("member_a", false, 5000);
    expect(household.toSnapshot().pausedAt).toBeNull();
    expect(household.toSnapshot().version).toBe(3);
    expect(household.toSnapshot().updatedAt).toBe(5000);
  });

  it("allows only the Assigner to update encrypted profile metadata", () => {
    const household = Household.initialize({
      assignerSlot: "member_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    expect(() => {
      household.updateProfile("member_b", UPDATED_ENVELOPE, "America/New_York", 2000);
    }).toThrow(DomainError);

    household.updateProfile("member_a", UPDATED_ENVELOPE, "America/New_York", 2000);
    const snapshot = household.toSnapshot();
    expect(snapshot.encryptedProfile).toEqual(UPDATED_ENVELOPE);
    expect(snapshot.timezone).toBe("America/New_York");
    expect(snapshot.version).toBe(2);
    expect(snapshot.updatedAt).toBe(2000);
  });

  it("validates and trims household profile display labels", () => {
    const valid = validateHouseholdProfile({
      ...DEFAULT_HOUSEHOLD_PROFILE,
      memberAName: "  Alex  ",
      currencyName: " Stars ",
    });
    expect(valid.memberAName).toBe("Alex");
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
      assignerSlot: "member_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });
    household.adjustPoints({
      actor: "member_a",
      kind: "bonus",
      amount: 40,
      entryId: "entry-1",
      encryptedMeta: null,
      nowMs: 1500,
    });

    const entries = household.swapRoles({
      actor: "member_a",
      balanceMode: "keep",
      resetEntryId: "unused-reset",
      swapEntryId: "swap-1",
      nowMs: 2000,
    });

    expect(household.roleFor("member_b")).toBe("assigner");
    expect(household.roleFor("member_a")).toBe("earner");
    expect(household.toSnapshot().balance).toBe(40);
    expect(household.toSnapshot().version).toBe(3);
    expect(entries).toEqual([
      {
        id: "swap-1",
        entryType: "role_swapped",
        delta: 0,
        balanceAfter: 40,
        actorSlot: "member_a",
        refId: null,
        encryptedMeta: null,
        createdAt: 2000,
      },
    ]);
  });

  it("resets positive or negative balance to 0 and logs both balance_reset and role_swapped", () => {
    const household = Household.initialize({
      assignerSlot: "member_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });
    household.adjustPoints({
      actor: "member_a",
      kind: "bonus",
      amount: 40,
      entryId: "entry-1",
      encryptedMeta: null,
      nowMs: 1500,
    });

    const resetFromPositive = household.swapRoles({
      actor: "member_a",
      balanceMode: "reset",
      resetEntryId: "reset-1",
      swapEntryId: "swap-1",
      nowMs: 2000,
    });

    expect(household.roleFor("member_b")).toBe("assigner");
    expect(household.toSnapshot().balance).toBe(0);
    expect(resetFromPositive).toEqual([
      {
        id: "reset-1",
        entryType: "balance_reset",
        delta: -40,
        balanceAfter: 0,
        actorSlot: "member_a",
        refId: null,
        encryptedMeta: null,
        createdAt: 2000,
      },
      {
        id: "swap-1",
        entryType: "role_swapped",
        delta: 0,
        balanceAfter: 0,
        actorSlot: "member_a",
        refId: null,
        encryptedMeta: null,
        createdAt: 2000,
      },
    ]);

    household.adjustPoints({
      actor: "member_b",
      kind: "deduction",
      amount: 15,
      entryId: "entry-2",
      encryptedMeta: null,
      nowMs: 2500,
    });

    const resetFromDebt = household.swapRoles({
      actor: "member_b",
      balanceMode: "reset",
      resetEntryId: "reset-2",
      swapEntryId: "swap-2",
      nowMs: 3000,
    });
    expect(household.roleFor("member_a")).toBe("assigner");
    expect(household.toSnapshot().balance).toBe(0);
    expect(resetFromDebt[0]?.entryType).toBe("balance_reset");
    expect(resetFromDebt[0]?.delta).toBe(15);
    expect(resetFromDebt[1]?.entryType).toBe("role_swapped");

    const resetFromZero = household.swapRoles({
      actor: "member_a",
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
      assignerSlot: "member_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    expect(() =>
      household.swapRoles({
        actor: "member_b",
        balanceMode: "keep",
        resetEntryId: "reset-denied",
        swapEntryId: "swap-denied",
        nowMs: 2000,
      }),
    ).toThrow(DomainError);
    expect(household.roleFor("member_a")).toBe("assigner");
  });

  it("resolves member display names, role labels, and enforces exported profile length limits", () => {
    const profile = {
      memberAName: "Alex",
      memberBName: "Sam",
      assignerRoleLabel: "Guide",
      earnerRoleLabel: "Star",
      currencyName: "Stars",
      currencyEmoji: "⭐",
    };

    expect(memberDisplayName(profile, "member_a")).toBe("Alex");
    expect(memberDisplayName(profile, "member_b")).toBe("Sam");
    expect(assignerDisplayName(profile, "member_b")).toBe("Sam");
    expect(earnerDisplayName(profile, "member_b")).toBe("Alex");
    expect(roleLabelForMember(profile, "member_b", "member_b")).toBe("Guide");
    expect(roleLabelForMember(profile, "member_b", "member_a")).toBe("Star");

    expect(() =>
      validateHouseholdProfile({
        ...profile,
        memberAName: "a".repeat(HOUSEHOLD_PROFILE_LIMITS.memberAName + 1),
      }),
    ).toThrow(DomainError);
  });

  it("validates and resolves Quick Notes presets with defaults, trimming, and bounds", () => {
    const profileWithoutPresets = {
      memberAName: "Alex",
      memberBName: "Sam",
      assignerRoleLabel: "Organizer",
      earnerRoleLabel: "Earner",
      currencyName: "Points",
      currencyEmoji: "✨",
    };
    expect(resolveQuickNotePresets(profileWithoutPresets)).toEqual(DEFAULT_QUICK_NOTE_PRESETS);

    const trimmed = validateQuickNotePresets([
      { id: "  p-1 ", kind: "bonus", amount: 5, label: "  Helped with dinner  " },
      { id: "p-2", kind: "deduction", amount: 10, label: "Forgot chore" },
    ]);
    expect(trimmed).toEqual([
      { id: "p-1", kind: "bonus", amount: 5, label: "Helped with dinner" },
      { id: "p-2", kind: "deduction", amount: 10, label: "Forgot chore" },
    ]);

    const validatedProfile = validateHouseholdProfile({
      ...profileWithoutPresets,
      quickNotes: trimmed,
    });
    expect(resolveQuickNotePresets(validatedProfile)).toEqual(trimmed);

    expect(() =>
      validateQuickNotePresets([{ id: "p-1", kind: "bonus", amount: 5, label: "   " }]),
    ).toThrow(DomainError);
    expect(() =>
      validateQuickNotePresets([{ id: "p-1", kind: "bonus", amount: 0, label: "Zero" }]),
    ).toThrow(DomainError);
    expect(() =>
      validateQuickNotePresets(
        Array.from({ length: HOUSEHOLD_PROFILE_LIMITS.maxQuickNotes + 1 }, (_, idx) => ({
          id: `p-${idx}`,
          kind: "bonus" as const,
          amount: 5,
          label: `Preset ${idx}`,
        })),
      ),
    ).toThrow(DomainError);
  });
});
