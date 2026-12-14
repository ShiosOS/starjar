import { describe, expect, it } from "vitest";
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

describe("HouseRule domain aggregate", () => {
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
});
