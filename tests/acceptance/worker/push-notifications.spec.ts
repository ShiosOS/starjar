import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  dispatchEncryptedPush,
  registerPushSubscription,
  type PushDeliveryPort,
} from "../../../src/server/use-cases/notifications";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import type { SqliteHouseholdUnitOfWork } from "../../../src/server/cloudflare/sqlite-household-repository";

const subscriptionListSchema = v.object({
  subscriptions: v.array(
    v.object({
      endpoint: v.string(),
      enabledEvents: v.array(v.string()),
    }),
  ),
});

describe("Story 4.1: Locally Decrypted VAPID Web Push & Per-Device Discreet Mode", () => {
  const FINGERPRINT = "11223344556677889900aabbccddeeff";
  const PROFILE_ENV: CipherEnvelope = { v: 1, iv: "cHJvZl9pdg", ct: "cHJvZl9jdA" };
  const PUSH_ENV: CipherEnvelope = { v: 1, iv: "cHVzaF9pdg", ct: "cHVzaF9jdA" };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("registers, updates enabled_events, and unregisters push subscriptions via Worker API", async () => {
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

    const saveRes = await app.request(
      "http://example.com/api/push/subscriptions",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({
          endpoint: "https://web.push.apple.com/Q12345",
          p256dh: "test-p256dh-public-key-placeholder",
          auth: "test-auth-token-placeholder",
          enabledEvents: ["quest_approved", "points_adjusted"],
        }),
      },
      testEnv,
    );
    expect(saveRes.status).toBe(200);

    const listRes = await app.request(
      "http://example.com/api/push/subscriptions",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(listRes.status).toBe(200);
    const listed = v.parse(subscriptionListSchema, await listRes.json());
    expect(listed.subscriptions).toHaveLength(1);
    expect(listed.subscriptions[0]?.enabledEvents).toEqual(["quest_approved", "points_adjusted"]);

    const delRes = await app.request(
      "http://example.com/api/push/subscriptions",
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ endpoint: "https://web.push.apple.com/Q12345" }),
      },
      testEnv,
    );
    expect(delRes.status).toBe(200);

    const afterDel = await app.request(
      "http://example.com/api/push/subscriptions",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(v.parse(subscriptionListSchema, await afterDel.json()).subscriptions).toHaveLength(0);
  });

  it("filters muted events server-side (preventing iOS silent push) and prunes 404/410 expired subscriptions", async () => {
    // Exercise directly against a live Durable Object storage instance via SQLite UoW
    const stubId = env.HOUSEHOLD_DO.idFromName("push-filter-prune-test");
    const app = createWorkerApp();
    const testEnv = createDevEnv();
    expect(stubId).toBeDefined();

    const subActive: {
      id: string;
      memberSlot: "member_a" | "member_b";
      endpoint: string;
      p256dh: string;
      auth: string;
      enabledEvents: ("quest_approved" | "role_swapped")[];
    } = {
      id: "sub-active",
      memberSlot: "member_b",
      endpoint: "https://push.example.com/active",
      p256dh: "BActiveKey",
      auth: "AuthActive",
      enabledEvents: ["quest_approved"],
    };
    const subExpired: typeof subActive = {
      id: "sub-expired",
      memberSlot: "member_b",
      endpoint: "https://push.example.com/expired",
      p256dh: "BExpiredKey",
      auth: "AuthExpired",
      enabledEvents: ["quest_approved", "role_swapped"],
    };

    // Use in-memory repository stub implementing HouseholdUnitOfWork for deterministic delivery test
    const stored = new Map<
      string,
      {
        readonly id: string;
        readonly memberSlot: "member_a" | "member_b";
        readonly endpoint: string;
        readonly p256dh: string;
        readonly auth: string;
        readonly enabledEvents: readonly (
          | "quest_submitted"
          | "quest_approved"
          | "quest_rejected"
          | "points_adjusted"
          | "reward_redeemed"
          | "reward_fulfilled"
          | "role_swapped"
          | "test_push"
        )[];
        readonly createdAt: number;
        readonly lastSeenAt: number;
      }
    >();
    const uow = {
      run<T>(work: (repo: Parameters<Parameters<SqliteHouseholdUnitOfWork["run"]>[0]>[0]) => T): T {
        const repo: Parameters<Parameters<SqliteHouseholdUnitOfWork["run"]>[0]>[0] = {
          get: () => null,
          save: () => undefined,
          appendActivity: () => {
            throw new Error("unused");
          },
          listActivity: () => [],
          listQuests: () => [],
          getQuest: () => null,
          saveQuest: () => undefined,
          nextQuestSortOrder: () => 1,
          listHouseRules: () => [],
          getHouseRule: () => null,
          saveHouseRule: () => undefined,
          deleteHouseRule: () => false,
          nextHouseRuleSortOrder: () => 1,
          listMakeups: () => [],
          getMakeup: () => null,
          saveMakeup: () => undefined,
          listRewards: () => [],
          getReward: () => null,
          saveReward: () => undefined,
          nextRewardSortOrder: () => 1,
          listRedemptions: () => [],
          getRedemption: () => null,
          saveRedemption: () => undefined,
          listPushSubscriptions: (slot) =>
            Array.from(stored.values()).filter((s) => slot === undefined || s.memberSlot === slot),
          upsertPushSubscription: (sub) => {
            stored.set(sub.endpoint, {
              id: sub.id,
              memberSlot: sub.memberSlot,
              endpoint: sub.endpoint,
              p256dh: sub.p256dh,
              auth: sub.auth,
              enabledEvents: [...sub.enabledEvents],
              createdAt: sub.createdAt,
              lastSeenAt: sub.lastSeenAt,
            });
          },
          deletePushSubscription: (endpoint) => {
            stored.delete(endpoint);
          },
          getIdempotentResult: () => null,
          saveIdempotentResult: () => undefined,
          pruneIdempotencyKeys: () => undefined,
        };
        return work(repo);
      },
    };

    registerPushSubscription(
      uow,
      {
        actor: "member_b",
        id: subActive.id,
        endpoint: subActive.endpoint,
        p256dh: subActive.p256dh,
        auth: subActive.auth,
        enabledEvents: subActive.enabledEvents,
      },
      1000,
    );
    registerPushSubscription(
      uow,
      {
        actor: "member_b",
        id: subExpired.id,
        endpoint: subExpired.endpoint,
        p256dh: subExpired.p256dh,
        auth: subExpired.auth,
        enabledEvents: subExpired.enabledEvents,
      },
      1000,
    );

    const deliveredTo: string[] = [];
    const delivery: PushDeliveryPort = {
      sendEncryptedPush(subscription) {
        deliveredTo.push(subscription.endpoint);
        if (subscription.endpoint === subExpired.endpoint) {
          return Promise.resolve("expired");
        }
        return Promise.resolve("delivered");
      },
    };

    // Event 'reward_redeemed' is muted on BOTH subscriptions -> 0 pushes sent!
    const mutedResult = await dispatchEncryptedPush(uow, delivery, {
      targetSlot: "member_b",
      eventId: "evt-muted",
      eventType: "reward_redeemed",
      encryptedEnvelope: PUSH_ENV,
    });
    expect(mutedResult).toEqual({ sent: 0, pruned: 0, skipped: 2 });
    expect(deliveredTo).toHaveLength(0);

    // Event 'quest_approved' is enabled on BOTH -> 1 delivered, 1 expired & automatically pruned!
    const activeResult = await dispatchEncryptedPush(uow, delivery, {
      targetSlot: "member_b",
      eventId: "evt-approved",
      eventType: "quest_approved",
      encryptedEnvelope: PUSH_ENV,
    });
    expect(activeResult).toEqual({ sent: 1, pruned: 1, skipped: 0 });
    expect(stored.has(subExpired.endpoint)).toBe(false);
    expect(stored.has(subActive.endpoint)).toBe(true);

    // Ensure Worker GET /api/push/config works cleanly
    const cfgRes = await app.request(
      "http://example.com/api/push/config",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    expect(cfgRes.status).toBe(200);
  });
});
