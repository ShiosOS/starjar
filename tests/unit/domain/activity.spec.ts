import { describe, expect, it } from "vitest";
import {
  validateOptionalNote,
  validatePositivePointAmount,
} from "../../../src/shared/domain/activity/activity-entry";
import { Household } from "../../../src/shared/domain/household/household";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../../src/shared/domain/shared/errors";

const SAMPLE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "AAAAAAAAAAAAAAAA",
  ct: "BBBBBBBBBBBBBBBBBBBBBBBB",
};

const NOTE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "CCCCCCCCCCCCCCCC",
  ct: "DDDDDDDDDDDDDDDDDDDDDDDD",
};

const FINGERPRINT = "0123456789abcdef0123456789abcdef";

describe("Story 2.1: Points Balance, Bonus/Deduction & Activity Invariants", () => {
  it("validates positive integer point amounts and optional notes", () => {
    expect(validatePositivePointAmount(15)).toBe(15);
    expect(() => validatePositivePointAmount(0)).toThrow(DomainError);
    expect(() => validatePositivePointAmount(-5)).toThrow(DomainError);
    expect(() => validatePositivePointAmount(2.5)).toThrow(DomainError);
    expect(() => validatePositivePointAmount(Number.NaN)).toThrow(DomainError);

    expect(validateOptionalNote("   ")).toBeNull();
    expect(validateOptionalNote("  Great job!  ")).toBe("Great job!");
    expect(() => validateOptionalNote("x".repeat(281))).toThrow(DomainError);
  });

  it("awards bonus points and deducts into negative debt as Assigner", () => {
    const household = Household.initialize({
      assignerSlot: "partner_a",
      keyFingerprint: FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    const bonus1 = household.adjustPoints({
      actor: "partner_a",
      kind: "bonus",
      amount: 20,
      entryId: "entry-1",
      encryptedMeta: null,
      nowMs: 2000,
    });
    expect(bonus1.entryType).toBe("bonus_awarded");
    expect(bonus1.delta).toBe(20);
    expect(bonus1.balanceAfter).toBe(20);

    const bonus2 = household.adjustPoints({
      actor: "partner_a",
      kind: "bonus",
      amount: 15,
      entryId: "entry-2",
      encryptedMeta: NOTE_ENVELOPE,
      nowMs: 3000,
    });
    expect(bonus2.balanceAfter).toBe(35);
    expect(bonus2.encryptedMeta).toEqual(NOTE_ENVELOPE);

    const deduction = household.adjustPoints({
      actor: "partner_a",
      kind: "deduction",
      amount: 50,
      entryId: "entry-3",
      encryptedMeta: NOTE_ENVELOPE,
      nowMs: 4000,
    });
    expect(deduction.entryType).toBe("points_deducted");
    expect(deduction.delta).toBe(-50);
    expect(deduction.balanceAfter).toBe(-15);
    expect(household.toSnapshot().balance).toBe(-15);
    expect(household.toSnapshot().version).toBe(4);
  });

  it("rejects point adjustments from the Earner with UNAUTHORIZED_ROLE", () => {
    const household = Household.initialize({
      assignerSlot: "partner_a",
      keyFingerprint: FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    expect(() => {
      household.adjustPoints({
        actor: "partner_b",
        kind: "bonus",
        amount: 10,
        entryId: "entry-bad",
        encryptedMeta: null,
        nowMs: 2000,
      });
    }).toThrow(DomainError);

    expect(household.toSnapshot().balance).toBe(0);
  });
});
