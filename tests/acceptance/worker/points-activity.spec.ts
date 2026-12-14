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

const activityEntrySchema = v.object({
  seq: v.number(),
  id: v.string(),
  entryType: v.picklist([
    "quest_completed",
    "quest_approved",
    "bonus_awarded",
    "points_deducted",
    "reward_redeemed",
    "reward_refunded",
    "role_swapped",
    "balance_reset",
  ]),
  delta: v.number(),
  balanceAfter: v.number(),
  actorSlot: v.picklist(["member_a", "member_b"]),
  refId: v.nullable(v.string()),
  encryptedMeta: v.nullable(cipherEnvelopeSchema),
  createdAt: v.number(),
});

const adjustResponseSchema = v.object({
  household: v.object({
    balance: v.number(),
    version: v.number(),
  }),
  entry: activityEntrySchema,
});

const activityListSchema = v.object({
  entries: v.array(activityEntrySchema),
  hasMore: v.boolean(),
});

describe("Points Adjustments, Idempotency & Append-Only Activity Log", () => {
  const FINGERPRINT = "abcdef0123456789abcdef0123456789";
  const PROFILE_ENV: CipherEnvelope = {
    v: 1,
    iv: "aXZfMTIzNDU2Nzg5MDEy",
    ct: "ZW5jcnlwdGVkX3Byb2ZpbGU",
  };
  const NOTE_ENV: CipherEnvelope = {
    v: 1,
    iv: "bm90ZV9pdl8xMjM0NTY",
    ct: "ZW5jcnlwdGVkX25vdGU",
  };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("awards bonuses, deducts into debt, enforces Earner rejection, and deduplicates Idempotency-Key retries", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    const initRes = await app.request(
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
    expect(initRes.status).toBe(201);

    const earnerRes = await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-earner-1",
        },
        body: JSON.stringify({
          kind: "bonus",
          amount: 10,
          entryId: "entry-earner",
          encryptedMeta: null,
        }),
      },
      testEnv,
    );
    expect(earnerRes.status).toBe(403);

    const bonusReqInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Dev-Member": "member_a",
        "Idempotency-Key": "idem-bonus-1",
      },
      body: JSON.stringify({
        kind: "bonus",
        amount: 20,
        entryId: "entry-bonus-1",
        encryptedMeta: NOTE_ENV,
      }),
    };

    const firstBonus = await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      bonusReqInit,
      testEnv,
    );
    expect(firstBonus.status).toBe(201);
    const firstPayload = v.parse(adjustResponseSchema, await firstBonus.json());
    expect(firstPayload.household.balance).toBe(20);
    expect(firstPayload.entry.entryType).toBe("bonus_awarded");
    expect(firstPayload.entry.delta).toBe(20);

    const retryBonus = await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      bonusReqInit,
      testEnv,
    );
    expect(retryBonus.status).toBe(201);
    const retryPayload = v.parse(adjustResponseSchema, await retryBonus.json());
    expect(retryPayload).toEqual(firstPayload);

    const deductRes = await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-deduct-1",
        },
        body: JSON.stringify({
          kind: "deduction",
          amount: 35,
          entryId: "entry-deduct-1",
          encryptedMeta: NOTE_ENV,
        }),
      },
      testEnv,
    );
    expect(deductRes.status).toBe(201);
    const deductPayload = v.parse(adjustResponseSchema, await deductRes.json());
    expect(deductPayload.household.balance).toBe(-15);
    expect(deductPayload.entry.entryType).toBe("points_deducted");
    expect(deductPayload.entry.delta).toBe(-35);

    const listRes = await app.request(
      "http://example.com/api/jars/jar-primary/activity?limit=10",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(listRes.status).toBe(200);
    const activity = v.parse(activityListSchema, await listRes.json());
    expect(activity.hasMore).toBe(false);
    expect(activity.entries).toHaveLength(2);
    expect(activity.entries[0]?.id).toBe("entry-deduct-1");
    expect(activity.entries[0]?.balanceAfter).toBe(-15);
    expect(activity.entries[1]?.id).toBe("entry-bonus-1");
    expect(activity.entries[1]?.balanceAfter).toBe(20);
  });
});
