import { describe, expect, it } from "vitest";
import { Household } from "../../../src/shared/domain/household/household";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { Redemption } from "../../../src/shared/domain/rewards/redemption";
import { Reward, validateRewardPayload } from "../../../src/shared/domain/rewards/reward";
import { DomainError } from "../../../src/shared/domain/shared/errors";

const SAMPLE_ENV: CipherEnvelope = { v: 1, iv: "aXZfMTIzNDU2", ct: "Y3RfcmV3YXJk" };
const SNAPSHOT_ENV: CipherEnvelope = { v: 1, iv: "c25hcF9pdl8x", ct: "c25hcF9jdF8x" };
const NOTE_ENV: CipherEnvelope = { v: 1, iv: "bm90ZV9pdl8x", ct: "bm90ZV9jdF8x" };
const FINGERPRINT = "0123456789abcdef0123456789abcdef";

describe("Reward, Redemption & Household redemption invariants", () => {
  it("validates reward payload and enforces stock limits and cooldown windows", () => {
    expect(
      validateRewardPayload({ title: "  Back Massage  ", description: "  30 mins  " }),
    ).toEqual({
      title: "Back Massage",
      description: "30 mins",
    });
    expect(() => validateRewardPayload({ title: "   ", description: "" })).toThrow(DomainError);

    const startMs = Date.UTC(2026, 10, 30, 12, 0, 0);
    const reward = Reward.create({
      id: "rew-1",
      encryptedPayload: SAMPLE_ENV,
      cost: 50,
      stockRemaining: 1,
      cooldownHours: 24,
      sortOrder: 1,
      nowMs: startMs,
    });

    reward.recordRedemption(startMs + 1000);
    expect(reward.toSnapshot().stockRemaining).toBe(0);

    // Out of stock rejected
    try {
      reward.recordRedemption(startMs + 2000);
      expect.unreachable("Should throw OUT_OF_STOCK");
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      if (error instanceof DomainError) {
        expect(error.code).toBe("OUT_OF_STOCK");
      }
    }

    // Restore stock on refund -> still in cooldown window (24h)
    reward.restoreStockOnRefund(startMs + 3000);
    expect(reward.toSnapshot().stockRemaining).toBe(1);

    try {
      reward.recordRedemption(startMs + 60 * 60 * 1000); // 1 hour later
      expect.unreachable("Should throw COOLDOWN_ACTIVE");
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      if (error instanceof DomainError) {
        expect(error.code).toBe("COOLDOWN_ACTIVE");
      }
    }

    // After 24h cooldown elapses, redemption succeeds
    reward.recordRedemption(startMs + 25 * 60 * 60 * 1000);
    expect(reward.toSnapshot().stockRemaining).toBe(0);
  });

  it("enforces strict balance >= cost on redemption (blocks debt) and supports atomic refund", () => {
    const household = Household.initialize({
      assignerSlot: "member_a",
      keyFingerprint: FINGERPRINT,
      encryptedProfile: SAMPLE_ENV,
      timezone: "UTC",
      nowMs: 1000,
    });

    // Balance is 0 -> redeeming 50 fails with INSUFFICIENT_POINTS
    try {
      household.redeemRewardPoints({
        actor: "member_b",
        cost: 50,
        redemptionId: "red-1",
        entryId: "ent-1",
        encryptedMeta: null,
        nowMs: 2000,
      });
      expect.unreachable("Should throw INSUFFICIENT_POINTS");
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      if (error instanceof DomainError) {
        expect(error.code).toBe("INSUFFICIENT_POINTS");
      }
    }

    // Award 50 -> exact balance redemption succeeds to 0
    household.adjustPoints({
      actor: "member_a",
      kind: "bonus",
      amount: 50,
      entryId: "ent-bonus",
      encryptedMeta: null,
      nowMs: 3000,
    });

    const redeemEntry = household.redeemRewardPoints({
      actor: "member_b",
      cost: 50,
      redemptionId: "red-1",
      entryId: "ent-redeem",
      encryptedMeta: SAMPLE_ENV,
      nowMs: 4000,
    });
    expect(household.toSnapshot().balance).toBe(0);
    expect(redeemEntry.entryType).toBe("reward_redeemed");
    expect(redeemEntry.delta).toBe(-50);

    // Refund restores 50
    const refundEntry = household.refundRewardPoints({
      actor: "member_a",
      cost: 50,
      redemptionId: "red-1",
      entryId: "ent-refund",
      encryptedMeta: SAMPLE_ENV,
      nowMs: 5000,
    });
    expect(household.toSnapshot().balance).toBe(50);
    expect(refundEntry.entryType).toBe("reward_refunded");
    expect(refundEntry.delta).toBe(50);
  });

  it("transitions Redemption from pending to fulfilled or refunded only once", () => {
    const redemption = Redemption.createPending({
      id: "red-1",
      rewardId: "rew-1",
      encryptedSnapshot: SNAPSHOT_ENV,
      cost: 50,
      redeemedBy: "member_b",
      nowMs: 1000,
    });

    redemption.fulfill(NOTE_ENV, 2000);
    expect(redemption.toSnapshot().status).toBe("fulfilled");
    expect(redemption.toSnapshot().resolvedNoteEnc).toEqual(NOTE_ENV);
    expect(() => {
      redemption.refund(null, 3000);
    }).toThrow(DomainError);
  });

  it("clears cooldown when refunding the redemption that triggered it and caps restored stock at 10,000", () => {
    const startMs = Date.UTC(2026, 10, 30, 12, 0, 0);
    const reward = Reward.create({
      id: "rew-cooldown-refund",
      encryptedPayload: SAMPLE_ENV,
      cost: 25,
      stockRemaining: 10_000,
      cooldownHours: 24,
      sortOrder: 1,
      nowMs: startMs,
    });

    const redeemedAt = startMs + 1000;
    reward.recordRedemption(redeemedAt);
    expect(reward.toSnapshot().lastRedeemedAt).toBe(redeemedAt);
    expect(reward.toSnapshot().stockRemaining).toBe(9_999);

    reward.restoreStockOnRefund(startMs + 2000, redeemedAt);
    expect(reward.toSnapshot().lastRedeemedAt).toBeNull();
    expect(reward.toSnapshot().stockRemaining).toBe(10_000);

    // Extra refund call cannot overflow past 10_000
    reward.restoreStockOnRefund(startMs + 3000);
    expect(reward.toSnapshot().stockRemaining).toBe(10_000);

    // Re-redeeming immediately succeeds because cooldown was cleared by the refund
    reward.recordRedemption(startMs + 4000);
    expect(reward.toSnapshot().stockRemaining).toBe(9_999);
  });
});
