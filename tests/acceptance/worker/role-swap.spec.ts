import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";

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
});

const swapResponseSchema = v.object({
  household: v.object({
    assignerSlot: v.picklist(["member_a", "member_b"]),
    balance: v.number(),
    version: v.number(),
  }),
  entries: v.array(activityEntrySchema),
});

const activityListSchema = v.object({
  entries: v.array(activityEntrySchema),
  hasMore: v.boolean(),
});

describe("Strict Assigner-Initiated Role Swapping", () => {
  const FINGERPRINT = "1234567890abcdef1234567890abcdef";
  const PROFILE_ENV: CipherEnvelope = {
    v: 1,
    iv: "aXZfMTIzNDU2Nzg5MDEy",
    ct: "ZW5jcnlwdGVkX3Byb2ZpbGU",
  };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("enforces Assigner-only swaps, supports keep/reset modes, logs Activity, and deduplicates retries", async () => {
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

    const awardRes = await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-award-40",
        },
        body: JSON.stringify({
          kind: "bonus",
          amount: 40,
          entryId: "entry-award-40",
          encryptedMeta: null,
        }),
      },
      testEnv,
    );
    expect(awardRes.status).toBe(201);

    const earnerSwap = await app.request(
      "http://example.com/api/jars/jar-primary/swap-roles",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-earner-swap",
        },
        body: JSON.stringify({
          balanceMode: "keep",
          resetEntryId: "reset-earner",
          swapEntryId: "swap-earner",
        }),
      },
      testEnv,
    );
    expect(earnerSwap.status).toBe(403);

    const keepReqInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Dev-Member": "member_a",
        "Idempotency-Key": "idem-swap-keep-1",
      },
      body: JSON.stringify({
        balanceMode: "keep",
        resetEntryId: "reset-keep-unused",
        swapEntryId: "swap-keep-1",
      }),
    };

    const firstKeep = await app.request(
      "http://example.com/api/jars/jar-primary/swap-roles",
      keepReqInit,
      testEnv,
    );
    expect(firstKeep.status).toBe(200);
    const keepPayload = v.parse(swapResponseSchema, await firstKeep.json());
    expect(keepPayload.household.assignerSlot).toBe("member_b");
    expect(keepPayload.household.balance).toBe(40);
    expect(keepPayload.entries).toHaveLength(1);
    expect(keepPayload.entries[0]?.entryType).toBe("role_swapped");

    // Idempotent retry must NOT double-swap or fail with 403
    const retryKeep = await app.request(
      "http://example.com/api/jars/jar-primary/swap-roles",
      keepReqInit,
      testEnv,
    );
    expect(retryKeep.status).toBe(200);
    expect(v.parse(swapResponseSchema, await retryKeep.json())).toEqual(keepPayload);

    // Member A is now Earner and cannot swap again
    const formerAssignerSwap = await app.request(
      "http://example.com/api/jars/jar-primary/swap-roles",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-former-assigner",
        },
        body: JSON.stringify({
          balanceMode: "reset",
          resetEntryId: "reset-denied",
          swapEntryId: "swap-denied",
        }),
      },
      testEnv,
    );
    expect(formerAssignerSwap.status).toBe(403);

    // Member B (new Assigner) swaps back choosing Reset to 0
    const resetSwap = await app.request(
      "http://example.com/api/jars/jar-primary/swap-roles",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-swap-reset-1",
        },
        body: JSON.stringify({
          balanceMode: "reset",
          resetEntryId: "reset-back-1",
          swapEntryId: "swap-back-1",
        }),
      },
      testEnv,
    );
    expect(resetSwap.status).toBe(200);
    const resetPayload = v.parse(swapResponseSchema, await resetSwap.json());
    expect(resetPayload.household.assignerSlot).toBe("member_a");
    expect(resetPayload.household.balance).toBe(0);
    expect(resetPayload.entries).toHaveLength(2);
    expect(resetPayload.entries[0]?.entryType).toBe("balance_reset");
    expect(resetPayload.entries[0]?.delta).toBe(-40);
    expect(resetPayload.entries[1]?.entryType).toBe("role_swapped");

    const activityRes = await app.request(
      "http://example.com/api/jars/jar-primary/activity?limit=10",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    expect(activityRes.status).toBe(200);
    const activity = v.parse(activityListSchema, await activityRes.json());
    expect(activity.entries.map((entry) => entry.entryType)).toEqual([
      "role_swapped",
      "balance_reset",
      "role_swapped",
      "bonus_awarded",
    ]);
  });
});
