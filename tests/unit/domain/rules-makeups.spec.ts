import { describe, expect, it } from "vitest";
import { Household } from "../../../src/shared/domain/household/household";
import {
  Makeup,
  parseMakeupStatus,
  validateMakeupPayload,
  validatePointsRestored,
} from "../../../src/shared/domain/makeups/makeup";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { HouseRule, validateHouseRulePayload } from "../../../src/shared/domain/rules/house-rule";
import { DomainError } from "../../../src/shared/domain/shared/errors";

const SAMPLE_ENV: CipherEnvelope = {
  v: 1,
  iv: "cnVsZV9pdl8xMjM0NTY",
  ct: "ZW5jcnlwdGVkX3J1bGVfcGF5bG9hZA",
};

const UPDATED_ENV: CipherEnvelope = {
  v: 1,
  iv: "dXBkYXRlZF9pdl8xMjM",
  ct: "ZW5jcnlwdGVkX3VwZGF0ZWRfcnVsZQ",
};

describe("HouseRule and Makeup domain aggregates", () => {
  it("creates and updates HouseRule with optional default bonus and deduction points", () => {
    expect(
      validateHouseRulePayload({ title: "  Shoes off at door  ", detail: "  Put on mat " }),
    ).toEqual({
      title: "Shoes off at door",
      detail: "Put on mat",
    });
    expect(() => validateHouseRulePayload({ title: "   ", detail: "" })).toThrow(DomainError);

    const rule = HouseRule.create({
      id: "rule-1",
      encryptedPayload: SAMPLE_ENV,
      defaultBonusPoints: 5,
      defaultDeductionPoints: 10,
      sortOrder: 1,
      nowMs: 1000,
    });
    expect(rule.toSnapshot()).toEqual({
      id: "rule-1",
      encryptedPayload: SAMPLE_ENV,
      defaultBonusPoints: 5,
      defaultDeductionPoints: 10,
      sortOrder: 1,
      createdAt: 1000,
      updatedAt: 1000,
    });

    rule.update({
      encryptedPayload: UPDATED_ENV,
      defaultBonusPoints: null,
      defaultDeductionPoints: 15,
      nowMs: 2000,
    });
    expect(rule.toSnapshot().defaultBonusPoints).toBeNull();
    expect(rule.toSnapshot().defaultDeductionPoints).toBe(15);
    expect(rule.toSnapshot().updatedAt).toBe(2000);

    expect(() =>
      HouseRule.create({
        id: "rule-bad",
        encryptedPayload: SAMPLE_ENV,
        defaultBonusPoints: 0,
        defaultDeductionPoints: null,
        sortOrder: 2,
        nowMs: 1000,
      }),
    ).toThrow(DomainError);
  });

  it("enforces Makeup lifecycle transitions (open -> pending_signoff -> sendBack -> signOff)", () => {
    expect(parseMakeupStatus("open")).toBe("open");
    expect(parseMakeupStatus("pending_signoff")).toBe("pending_signoff");
    expect(parseMakeupStatus("cleared")).toBe("cleared");
    expect(parseMakeupStatus("bogus")).toBeNull();

    expect(validateMakeupPayload({ title: "  Wipe table ", detail: " Use spray  " })).toEqual({
      title: "Wipe table",
      detail: "Use spray",
    });
    expect(() => validateMakeupPayload({ title: "", detail: "" })).toThrow(DomainError);

    expect(validatePointsRestored(0)).toBe(0);
    expect(validatePointsRestored(15)).toBe(15);
    expect(() => validatePointsRestored(-5)).toThrow(DomainError);

    const makeup = Makeup.create({
      id: "makeup-1",
      ruleId: "rule-1",
      encryptedPayload: SAMPLE_ENV,
      pointsRestored: 10,
      nowMs: 1000,
    });
    expect(makeup.status).toBe("open");

    // Cannot sign off before Earner marks done
    expect(() => {
      makeup.signOff(1500);
    }).toThrow(DomainError);

    makeup.submitDone({ pendingNoteEnc: SAMPLE_ENV, nowMs: 2000 });
    expect(makeup.status).toBe("pending_signoff");
    expect(makeup.toSnapshot().pendingNoteEnc).toEqual(SAMPLE_ENV);

    // Send back with feedback note reopens and clears pendingNoteEnc
    makeup.sendBack({ feedbackNoteEnc: UPDATED_ENV, nowMs: 3000 });
    expect(makeup.status).toBe("open");
    expect(makeup.toSnapshot().pendingNoteEnc).toBeNull();
    expect(makeup.toSnapshot().lastFeedbackNoteEnc).toEqual(UPDATED_ENV);

    // Resubmit and sign off
    makeup.submitDone({ pendingNoteEnc: null, nowMs: 4000 });
    makeup.signOff(5000);
    expect(makeup.status).toBe("cleared");
    expect(makeup.toSnapshot().lastFeedbackNoteEnc).toBeNull();

    // Cannot resubmit a cleared make-up
    expect(() => {
      makeup.submitDone({ pendingNoteEnc: null, nowMs: 6000 });
    }).toThrow(DomainError);
  });

  it("records makeup_cleared on Household for both 0-point follow-ups and debt-relief restoration", () => {
    const household = Household.initialize({
      assignerSlot: "member_a",
      keyFingerprint: "0123456789abcdef0123456789abcdef",
      encryptedProfile: SAMPLE_ENV,
      timezone: "UTC",
      nowMs: 1000,
    });

    // Earner cannot clear make-ups
    expect(() =>
      household.recordMakeupCleared({
        actor: "member_b",
        pointsRestored: 0,
        makeupId: "m-1",
        entryId: "e-1",
        encryptedMeta: null,
        nowMs: 1500,
      }),
    ).toThrow(DomainError);

    // 0-point follow-up clears with delta 0
    const zeroEntry = household.recordMakeupCleared({
      actor: "member_a",
      pointsRestored: 0,
      makeupId: "m-1",
      entryId: "e-1",
      encryptedMeta: SAMPLE_ENV,
      nowMs: 2000,
    });
    expect(zeroEntry.entryType).toBe("makeup_cleared");
    expect(zeroEntry.delta).toBe(0);
    expect(zeroEntry.balanceAfter).toBe(0);

    // Debt-relief make-up restores configured points
    const restoredEntry = household.recordMakeupCleared({
      actor: "member_a",
      pointsRestored: 10,
      makeupId: "m-2",
      entryId: "e-2",
      encryptedMeta: SAMPLE_ENV,
      nowMs: 3000,
    });
    expect(restoredEntry.entryType).toBe("makeup_cleared");
    expect(restoredEntry.delta).toBe(10);
    expect(restoredEntry.balanceAfter).toBe(10);
    expect(household.toSnapshot().balance).toBe(10);
  });
});
