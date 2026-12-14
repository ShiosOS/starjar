import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import {
  jarListDtoSchema,
  jarSyncStateDtoSchema,
} from "../../../src/shared/contracts/wire-schemas";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";

const SAMPLE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "c2FtcGxlX2l2XzEyMzQ",
  ct: "ZW5jcnlwdGVkX3BheWxvYWQ",
};

describe("Worker + SQLite DO atomic GET /api/jars/:jarId/sync acceptance", () => {
  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("returns empty jars list and 409 on jar sync when household is not initialized", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    const jarsRes = await app.request(
      "http://example.com/api/jars",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    expect(jarsRes.status).toBe(200);
    expect(v.parse(jarListDtoSchema, await jarsRes.json())).toEqual({ jars: [] });

    const res = await app.request(
      "http://example.com/api/jars/jar-primary/sync",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    expect(res.status).toBe(409);
  });

  it("returns all collections consistently under one household.version and honors query flags", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    async function postJson(
      path: string,
      member: "member_a" | "member_b",
      body: unknown,
      idempotencyKey?: string,
    ): Promise<Response> {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Dev-Member": member,
      };
      if (idempotencyKey !== undefined) {
        headers["Idempotency-Key"] = idempotencyKey;
      }
      return app.request(
        `http://example.com${path}`,
        { method: "POST", headers, body: JSON.stringify(body) },
        testEnv,
      );
    }

    expect(
      (
        await postJson("/api/household/init", "member_a", {
          assignerSlot: "member_a",
          keyFingerprint: "0123456789abcdef0123456789abcdef",
          encryptedProfile: SAMPLE_ENVELOPE,
          timezone: "UTC",
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await postJson(
          "/api/jars/jar-primary/points/adjust",
          "member_a",
          {
            kind: "bonus",
            amount: 50,
            entryId: "sync-entry-bonus",
            encryptedMeta: SAMPLE_ENVELOPE,
          },
          "sync-idem-bonus",
        )
      ).status,
    ).toBe(201);

    expect(
      (
        await postJson("/api/jars/jar-primary/quests", "member_a", {
          id: "sync-quest-active",
          encryptedPayload: SAMPLE_ENVELOPE,
          points: 10,
          requiresApproval: false,
          recurrence: { type: "daily" },
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await postJson("/api/jars/jar-primary/quests", "member_a", {
          id: "sync-quest-archived",
          encryptedPayload: SAMPLE_ENVELOPE,
          points: 15,
          requiresApproval: false,
          recurrence: { type: "none" },
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await app.request(
          "http://example.com/api/jars/jar-primary/quests/sync-quest-archived/archive",
          { method: "POST", headers: { "X-Dev-Member": "member_a" } },
          testEnv,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await postJson("/api/jars/jar-primary/rules", "member_a", {
          id: "sync-rule-1",
          encryptedPayload: SAMPLE_ENVELOPE,
          defaultBonusPoints: 5,
          defaultDeductionPoints: 5,
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await postJson("/api/jars/jar-primary/rewards", "member_a", {
          id: "sync-reward-active",
          encryptedPayload: SAMPLE_ENVELOPE,
          cost: 20,
          stockRemaining: 3,
          cooldownHours: null,
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await postJson("/api/jars/jar-primary/rewards", "member_a", {
          id: "sync-reward-inactive",
          encryptedPayload: SAMPLE_ENVELOPE,
          cost: 30,
          stockRemaining: null,
          cooldownHours: null,
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await app.request(
          "http://example.com/api/jars/jar-primary/rewards/sync-reward-inactive",
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
            body: JSON.stringify({
              encryptedPayload: SAMPLE_ENVELOPE,
              cost: 30,
              stockRemaining: null,
              cooldownHours: null,
              active: false,
            }),
          },
          testEnv,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await postJson(
          "/api/jars/jar-primary/rewards/sync-reward-active/redeem",
          "member_b",
          {
            redemptionId: "sync-redemption-1",
            entryId: "sync-entry-redeem",
            encryptedSnapshot: SAMPLE_ENVELOPE,
            encryptedActivityMeta: SAMPLE_ENVELOPE,
          },
          "sync-idem-redeem",
        )
      ).status,
    ).toBe(201);

    expect(
      (
        await postJson(
          "/api/jars/jar-primary/themes",
          "member_b",
          {
            id: "sync-theme-1",
            encryptedPayload: SAMPLE_ENVELOPE,
          },
          "sync-idem-theme",
        )
      ).status,
    ).toBe(201);

    const defaultSyncRes = await app.request(
      "http://example.com/api/jars/jar-primary/sync",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(defaultSyncRes.status).toBe(200);
    const defaultSync = v.parse(jarSyncStateDtoSchema, await defaultSyncRes.json());
    expect(defaultSync.initialized).toBe(true);
    expect(defaultSync.household.balance).toBe(30);
    expect(defaultSync.quests.map((q) => q.id)).toEqual(["sync-quest-active"]);
    expect(defaultSync.rules.map((r) => r.id)).toEqual(["sync-rule-1"]);
    expect(defaultSync.rewards.map((r) => r.id)).toEqual(["sync-reward-active"]);
    expect(defaultSync.redemptions.map((r) => r.id)).toEqual(["sync-redemption-1"]);
    expect(defaultSync.themes.map((t) => t.id)).toEqual(["sync-theme-1"]);
    expect(defaultSync.activity.entries).toHaveLength(2);
    expect(defaultSync.activity.hasMore).toBe(false);
    expect(defaultSync.activity.entries[0]?.balanceAfter).toBe(defaultSync.household.balance);

    const expandedSyncRes = await app.request(
      "http://example.com/api/jars/jar-primary/sync?includeArchived=true&includeInactive=true&activityLimit=2",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    expect(expandedSyncRes.status).toBe(200);
    const expandedSync = v.parse(jarSyncStateDtoSchema, await expandedSyncRes.json());
    expect(expandedSync.initialized).toBe(true);

    expect(expandedSync.household.version).toBe(defaultSync.household.version);
    expect(expandedSync.quests.map((q) => q.id)).toEqual([
      "sync-quest-active",
      "sync-quest-archived",
    ]);
    expect(expandedSync.rewards.map((r) => r.id)).toEqual([
      "sync-reward-active",
      "sync-reward-inactive",
    ]);
    expect(expandedSync.activity.entries).toHaveLength(2);
    expect(expandedSync.activity.hasMore).toBe(false);

    const invalidLimitSyncRes = await app.request(
      "http://example.com/api/jars/jar-primary/sync?activityLimit=abc",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    expect(invalidLimitSyncRes.status).toBe(200);
    const invalidLimitSync = v.parse(jarSyncStateDtoSchema, await invalidLimitSyncRes.json());
    expect(invalidLimitSync.initialized).toBe(true);
    expect(invalidLimitSync.activity.entries).toHaveLength(2);
    expect(invalidLimitSync.activity.hasMore).toBe(false);
  });
});
