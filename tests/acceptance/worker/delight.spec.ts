import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import {
  activityPageDtoSchema,
  activityReactionRecordSchema,
  activityReactionSchema,
  adjustPointsResponseSchema,
  householdStateDtoSchema,
  redemptionActionResponseSchema,
  setActivityReactionResponseSchema,
} from "../../../src/shared/contracts/wire-schemas";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";

describe("Issue #61: Pinned Starjar Goal, 1-Tap Reversal, and Activity Emoji Reactions", () => {
  const FINGERPRINT = "0123456789abcdef0123456789abcdef";
  const PROFILE_ENV: CipherEnvelope = { v: 1, iv: "cHJvZl9pdg", ct: "cHJvZl9jdA" };
  const REWARD_ENV: CipherEnvelope = { v: 1, iv: "cmV3YXJkX2l2", ct: "cmV3YXJkX2N0" };
  const META_ENV: CipherEnvelope = { v: 1, iv: "bWV0YV9pdg", ct: "bWV0YV9jdA" };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  async function ensureHouseholdInitialized(
    app: ReturnType<typeof createWorkerApp>,
    testEnv: WorkerEnv,
  ): Promise<number> {
    const stateRes = await app.request(
      "http://example.com/api/household",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    const existing = v.parse(householdStateDtoSchema, await stateRes.json());
    if (existing.initialized) {
      return existing.household.balance;
    }
    const res = await app.request(
      "http://example.com/api/household/init",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          assignerSlot: "member_a",
          keyFingerprint: FINGERPRINT,
          encryptedProfile: PROFILE_ENV,
          timezone: "UTC",
        }),
      },
      testEnv,
    );
    expect(res.status).toBe(201);
    const created = v.parse(householdStateDtoSchema, await res.json());
    expect(created.initialized).toBe(true);
    return created.initialized ? created.household.balance : 0;
  }

  it("allows either member to pin/unpin an active reward and auto-clears pin on redeem or pause", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();
    await ensureHouseholdInitialized(app, testEnv);

    const bonusRes = await app.request(
      "http://example.com/api/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "delight-seed-points",
        },
        body: JSON.stringify({
          kind: "bonus",
          amount: 100,
          entryId: "delight-seed-entry",
          encryptedMeta: null,
        }),
      },
      testEnv,
    );
    expect(bonusRes.status).toBe(201);

    for (const rewardId of ["reward-pin-1", "reward-pin-2"]) {
      const createRes = await app.request(
        "http://example.com/api/rewards",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
          body: JSON.stringify({
            id: rewardId,
            encryptedPayload: REWARD_ENV,
            cost: 25,
            stockRemaining: 2,
            cooldownHours: null,
          }),
        },
        testEnv,
      );
      expect(createRes.status).toBe(201);
    }

    const unknownPinRes = await app.request(
      "http://example.com/api/household/pinned-reward",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ rewardId: "does-not-exist" }),
      },
      testEnv,
    );
    expect(unknownPinRes.status).toBe(409);

    const earnerPinRes = await app.request(
      "http://example.com/api/household/pinned-reward",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ rewardId: "reward-pin-1" }),
      },
      testEnv,
    );
    expect(earnerPinRes.status).toBe(200);
    const pinnedState = v.parse(householdStateDtoSchema, await earnerPinRes.json());
    expect(pinnedState.initialized && pinnedState.household.pinnedRewardId).toBe("reward-pin-1");

    const redeemRes = await app.request(
      "http://example.com/api/rewards/reward-pin-1/redeem",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "delight-redeem-pin-1",
        },
        body: JSON.stringify({
          redemptionId: "delight-red-1",
          entryId: "delight-red-entry-1",
          encryptedSnapshot: REWARD_ENV,
          encryptedActivityMeta: null,
        }),
      },
      testEnv,
    );
    expect(redeemRes.status).toBe(201);
    const redeemed = v.parse(redemptionActionResponseSchema, await redeemRes.json());
    expect(redeemed.household.pinnedRewardId).toBeNull();

    const assignerPinRes = await app.request(
      "http://example.com/api/household/pinned-reward",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({ rewardId: "reward-pin-2" }),
      },
      testEnv,
    );
    expect(assignerPinRes.status).toBe(200);

    const pauseRewardRes = await app.request(
      "http://example.com/api/rewards/reward-pin-2",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          encryptedPayload: REWARD_ENV,
          cost: 25,
          stockRemaining: 2,
          cooldownHours: null,
          active: false,
        }),
      },
      testEnv,
    );
    expect(pauseRewardRes.status).toBe(200);

    const afterPauseHousehold = v.parse(
      householdStateDtoSchema,
      await (
        await app.request(
          "http://example.com/api/household",
          { headers: { "X-Dev-Member": "member_a" } },
          testEnv,
        )
      ).json(),
    );
    expect(
      afterPauseHousehold.initialized && afterPauseHousehold.household.pinnedRewardId,
    ).toBeNull();

    const inactivePinRes = await app.request(
      "http://example.com/api/household/pinned-reward",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({ rewardId: "reward-pin-2" }),
      },
      testEnv,
    );
    expect(inactivePinRes.status).toBe(409);

    const unpinRes = await app.request(
      "http://example.com/api/household/pinned-reward",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ rewardId: null }),
      },
      testEnv,
    );
    expect(unpinRes.status).toBe(200);
  });

  it("reverses bonus and deduction entries idempotently, preserves append-only ledger, and blocks double reversal", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();
    const startingBalance = await ensureHouseholdInitialized(app, testEnv);

    const bonusRes = await app.request(
      "http://example.com/api/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-bonus-30",
        },
        body: JSON.stringify({
          kind: "bonus",
          amount: 30,
          entryId: "entry-bonus-30",
          encryptedMeta: META_ENV,
        }),
      },
      testEnv,
    );
    expect(bonusRes.status).toBe(201);

    const earnerReverse = await app.request(
      "http://example.com/api/activity/entry-bonus-30/reverse",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-reverse-denied",
        },
        body: JSON.stringify({ entryId: "entry-reverse-denied", encryptedMeta: null }),
      },
      testEnv,
    );
    expect(earnerReverse.status).toBe(403);

    const missingKeyRes = await app.request(
      "http://example.com/api/activity/entry-bonus-30/reverse",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({ entryId: "entry-reverse-nokey", encryptedMeta: null }),
      },
      testEnv,
    );
    expect(missingKeyRes.status).toBe(400);

    const reverseRes = await app.request(
      "http://example.com/api/activity/entry-bonus-30/reverse",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-reverse-30",
        },
        body: JSON.stringify({ entryId: "entry-reverse-30", encryptedMeta: META_ENV }),
      },
      testEnv,
    );
    expect(reverseRes.status).toBe(201);
    const reversed = v.parse(adjustPointsResponseSchema, await reverseRes.json());
    expect(reversed.household.balance).toBe(startingBalance);
    expect(reversed.entry.entryType).toBe("points_deducted");
    expect(reversed.entry.delta).toBe(-30);
    expect(reversed.entry.refId).toBe("entry-bonus-30");

    const replayRes = await app.request(
      "http://example.com/api/activity/entry-bonus-30/reverse",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-reverse-30",
        },
        body: JSON.stringify({ entryId: "entry-reverse-30", encryptedMeta: META_ENV }),
      },
      testEnv,
    );
    expect(replayRes.status).toBe(201);
    const replayed = v.parse(adjustPointsResponseSchema, await replayRes.json());
    expect(replayed).toEqual(reversed);

    const doubleReverse = await app.request(
      "http://example.com/api/activity/entry-bonus-30/reverse",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-reverse-30-second",
        },
        body: JSON.stringify({ entryId: "entry-reverse-30-second", encryptedMeta: null }),
      },
      testEnv,
    );
    expect(doubleReverse.status).toBe(409);

    const reverseOfReversal = await app.request(
      "http://example.com/api/activity/entry-reverse-30/reverse",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-reverse-of-reverse",
        },
        body: JSON.stringify({ entryId: "entry-reverse-of-reverse", encryptedMeta: null }),
      },
      testEnv,
    );
    expect(reverseOfReversal.status).toBe(409);

    const deductRes = await app.request(
      "http://example.com/api/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-deduct-12",
        },
        body: JSON.stringify({
          kind: "deduction",
          amount: 12,
          entryId: "entry-deduct-12",
          encryptedMeta: null,
        }),
      },
      testEnv,
    );
    expect(deductRes.status).toBe(201);

    const reverseDeductRes = await app.request(
      "http://example.com/api/activity/entry-deduct-12/reverse",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-reverse-deduct-12",
        },
        body: JSON.stringify({ entryId: "entry-reverse-deduct-12", encryptedMeta: null }),
      },
      testEnv,
    );
    expect(reverseDeductRes.status).toBe(201);
    const reversedDeduct = v.parse(adjustPointsResponseSchema, await reverseDeductRes.json());
    expect(reversedDeduct.household.balance).toBe(startingBalance);
    expect(reversedDeduct.entry.entryType).toBe("bonus_awarded");
    expect(reversedDeduct.entry.delta).toBe(12);
    expect(reversedDeduct.entry.refId).toBe("entry-deduct-12");

    const activityRes = await app.request(
      "http://example.com/api/activity",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    const page = v.parse(activityPageDtoSchema, await activityRes.json());
    expect(page.entries.slice(0, 4).map((entry) => entry.id)).toEqual([
      "entry-reverse-deduct-12",
      "entry-deduct-12",
      "entry-reverse-30",
      "entry-bonus-30",
    ]);
  });

  it("supports toggling, updating, and clearing emoji reactions across both members with version bumps", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();
    await ensureHouseholdInitialized(app, testEnv);

    const adjustRes = await app.request(
      "http://example.com/api/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-react-seed",
        },
        body: JSON.stringify({
          kind: "bonus",
          amount: 15,
          entryId: "entry-react-1",
          encryptedMeta: null,
        }),
      },
      testEnv,
    );
    expect(adjustRes.status).toBe(201);
    const seeded = v.parse(adjustPointsResponseSchema, await adjustRes.json());
    expect(seeded.entry.reactions).toEqual([]);

    expect(v.safeParse(activityReactionSchema, "🔥").success).toBe(false);
    expect(v.safeParse(activityReactionSchema, "❤️").success).toBe(true);

    const badEmoji = await app.request(
      "http://example.com/api/activity/entry-react-1/reaction",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ reaction: "🔥" }),
      },
      testEnv,
    );
    expect(badEmoji.status).toBe(400);

    const missingEntry = await app.request(
      "http://example.com/api/activity/no-such-entry/reaction",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ reaction: "❤️" }),
      },
      testEnv,
    );
    expect(missingEntry.status).toBe(409);

    const reactB1 = await app.request(
      "http://example.com/api/activity/entry-react-1/reaction",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ reaction: "❤️" }),
      },
      testEnv,
    );
    expect(reactB1.status).toBe(200);
    const parsedB1 = v.parse(setActivityReactionResponseSchema, await reactB1.json());
    expect(parsedB1.version).toBe(seeded.household.version + 1);
    expect(parsedB1.entry.reactions).toHaveLength(1);
    const firstReaction = v.parse(activityReactionRecordSchema, parsedB1.entry.reactions[0]);
    expect(firstReaction.memberSlot).toBe("member_b");
    expect(firstReaction.reaction).toBe("❤️");

    const reactA1 = await app.request(
      "http://example.com/api/activity/entry-react-1/reaction",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({ reaction: "🎉" }),
      },
      testEnv,
    );
    expect(reactA1.status).toBe(200);
    const parsedA1 = v.parse(setActivityReactionResponseSchema, await reactA1.json());
    expect(parsedA1.version).toBe(parsedB1.version + 1);
    expect(parsedA1.entry.reactions).toHaveLength(2);

    const reactB2 = await app.request(
      "http://example.com/api/activity/entry-react-1/reaction",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ reaction: "⭐" }),
      },
      testEnv,
    );
    expect(reactB2.status).toBe(200);
    const parsedB2 = v.parse(setActivityReactionResponseSchema, await reactB2.json());
    expect(parsedB2.entry.reactions.find((r) => r.memberSlot === "member_b")?.reaction).toBe("⭐");

    const clearB = await app.request(
      "http://example.com/api/activity/entry-react-1/reaction",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ reaction: null }),
      },
      testEnv,
    );
    expect(clearB.status).toBe(200);
    const parsedClearB = v.parse(setActivityReactionResponseSchema, await clearB.json());
    expect(parsedClearB.entry.reactions).toHaveLength(1);
    expect(parsedClearB.entry.reactions[0]?.memberSlot).toBe("member_a");
    expect(parsedClearB.entry.reactions[0]?.reaction).toBe("🎉");

    const listRes = await app.request(
      "http://example.com/api/activity",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    const page = v.parse(activityPageDtoSchema, await listRes.json());
    expect(page.entries[0]?.reactions).toEqual(parsedClearB.entry.reactions);
  });
});
