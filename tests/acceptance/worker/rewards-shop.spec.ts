import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";

const cipherEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.string(),
  ct: v.string(),
});

const rewardSchema = v.object({
  id: v.string(),
  encryptedPayload: cipherEnvelopeSchema,
  cost: v.number(),
  stockRemaining: v.nullable(v.number()),
  cooldownHours: v.nullable(v.number()),
  active: v.boolean(),
});

const redemptionSchema = v.object({
  id: v.string(),
  rewardId: v.string(),
  encryptedSnapshot: cipherEnvelopeSchema,
  cost: v.number(),
  status: v.picklist(["pending", "fulfilled", "refunded"]),
  resolvedNoteEnc: v.nullable(cipherEnvelopeSchema),
});

const shopResponseSchema = v.object({
  rewards: v.array(rewardSchema),
  redemptions: v.array(redemptionSchema),
});

const redemptionActionSchema = v.object({
  household: v.object({ balance: v.number(), version: v.number() }),
  reward: v.nullable(rewardSchema),
  redemption: redemptionSchema,
});

describe("Rewards Shop & Fulfillment Queue", () => {
  const FINGERPRINT = "aabbccddeeff00112233445566778899";
  const PROFILE_ENV: CipherEnvelope = { v: 1, iv: "cHJvZl9pdg", ct: "cHJvZl9jdA" };
  const REWARD_ENV: CipherEnvelope = { v: 1, iv: "cmV3X2l2", ct: "cmV3X2N0" };
  const REWARD_EDITED_ENV: CipherEnvelope = { v: 1, iv: "ZWRpdF9pdg", ct: "ZWRpdF9jdA" };
  const SNAPSHOT_ENV: CipherEnvelope = { v: 1, iv: "c25hcF9pdg", ct: "c25hcF9jdA" };
  const NOTE_ENV: CipherEnvelope = { v: 1, iv: "bm90ZV9pdg", ct: "bm90ZV9jdA" };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("enforces balance >= cost, stock limits, atomic redeem/refund/fulfill, and preserves immutable redemption snapshots", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    await app.request(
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

    // Earner cannot create rewards
    const earnerCreate = await app.request(
      "http://example.com/api/jars/jar-primary/rewards",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({
          id: "rew-denied",
          encryptedPayload: REWARD_ENV,
          cost: 50,
          stockRemaining: 1,
          cooldownHours: null,
        }),
      },
      testEnv,
    );
    expect(earnerCreate.status).toBe(403);

    // Assigner creates reward costing 50 with stock 1
    const createRes = await app.request(
      "http://example.com/api/jars/jar-primary/rewards",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          id: "rew-1",
          encryptedPayload: REWARD_ENV,
          cost: 50,
          stockRemaining: 1,
          cooldownHours: null,
        }),
      },
      testEnv,
    );
    expect(createRes.status).toBe(201);

    // Award 40 -> insufficient points (40 < 50)
    await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-40",
        },
        body: JSON.stringify({ kind: "bonus", amount: 40, entryId: "e-40", encryptedMeta: null }),
      },
      testEnv,
    );

    const lowBalanceRedeem = await app.request(
      "http://example.com/api/jars/jar-primary/rewards/rew-1/redeem",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-low",
        },
        body: JSON.stringify({
          redemptionId: "red-low",
          entryId: "e-low",
          encryptedSnapshot: SNAPSHOT_ENV,
          encryptedActivityMeta: null,
        }),
      },
      testEnv,
    );
    expect(lowBalanceRedeem.status).toBe(409);

    // Award +10 -> balance is 50 -> redeem succeeds atomically (balance 0, stock 0)
    await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-10",
        },
        body: JSON.stringify({ kind: "bonus", amount: 10, entryId: "e-10", encryptedMeta: null }),
      },
      testEnv,
    );

    const redeemInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Dev-Member": "member_b",
        "Idempotency-Key": "idem-redeem-1",
      },
      body: JSON.stringify({
        redemptionId: "red-1",
        entryId: "e-red-1",
        encryptedSnapshot: SNAPSHOT_ENV,
        encryptedActivityMeta: NOTE_ENV,
      }),
    };
    const redeemRes = await app.request(
      "http://example.com/api/jars/jar-primary/rewards/rew-1/redeem",
      redeemInit,
      testEnv,
    );
    expect(redeemRes.status).toBe(201);
    const redeemed = v.parse(redemptionActionSchema, await redeemRes.json());
    expect(redeemed.household.balance).toBe(0);
    expect(redeemed.reward?.stockRemaining).toBe(0);
    expect(redeemed.redemption.status).toBe("pending");

    // Idempotent retry returns same response
    const redeemRetry = await app.request(
      "http://example.com/api/jars/jar-primary/rewards/rew-1/redeem",
      redeemInit,
      testEnv,
    );
    expect(redeemRetry.status).toBe(201);
    expect(v.parse(redemptionActionSchema, await redeemRetry.json())).toEqual(redeemed);

    // Refund restores balance to 50 and stock to 1
    const refundRes = await app.request(
      "http://example.com/api/jars/jar-primary/redemptions/red-1/refund",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-refund-1",
        },
        body: JSON.stringify({
          entryId: "e-ref-1",
          encryptedResolvedNote: NOTE_ENV,
          encryptedActivityMeta: NOTE_ENV,
        }),
      },
      testEnv,
    );
    expect(refundRes.status).toBe(200);
    const refunded = v.parse(redemptionActionSchema, await refundRes.json());
    expect(refunded.household.balance).toBe(50);
    expect(refunded.reward?.stockRemaining).toBe(1);
    expect(refunded.redemption.status).toBe("refunded");

    // Redeem again, then edit & deactivate reward, then fulfill -> snapshot stays intact
    const redeem2 = await app.request(
      "http://example.com/api/jars/jar-primary/rewards/rew-1/redeem",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-redeem-2",
        },
        body: JSON.stringify({
          redemptionId: "red-2",
          entryId: "e-red-2",
          encryptedSnapshot: SNAPSHOT_ENV,
          encryptedActivityMeta: NOTE_ENV,
        }),
      },
      testEnv,
    );
    expect(redeem2.status).toBe(201);

    const deactivate = await app.request(
      "http://example.com/api/jars/jar-primary/rewards/rew-1",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          encryptedPayload: REWARD_EDITED_ENV,
          cost: 99,
          stockRemaining: 5,
          cooldownHours: null,
          active: false,
        }),
      },
      testEnv,
    );
    expect(deactivate.status).toBe(200);

    const fulfillRes = await app.request(
      "http://example.com/api/jars/jar-primary/redemptions/red-2/fulfill",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-fulfill-2",
        },
        body: JSON.stringify({
          encryptedResolvedNote: NOTE_ENV,
        }),
      },
      testEnv,
    );
    expect(fulfillRes.status).toBe(200);
    const fulfilled = v.parse(redemptionActionSchema, await fulfillRes.json());
    expect(fulfilled.household.balance).toBe(0);
    expect(fulfilled.redemption.status).toBe("fulfilled");
    expect(fulfilled.redemption.encryptedSnapshot).toEqual(SNAPSHOT_ENV);

    const shopRes = await app.request(
      "http://example.com/api/jars/jar-primary/shop",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(shopRes.status).toBe(200);
    const shop = v.parse(shopResponseSchema, await shopRes.json());
    expect(shop.rewards).toHaveLength(0); // deactivated reward hidden for Earner
    expect(shop.redemptions).toHaveLength(2);
    expect(shop.redemptions[0]?.encryptedSnapshot).toEqual(SNAPSHOT_ENV);
  });
});
