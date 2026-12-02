import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  dispatchJarEncryptedPush,
  registerPushSubscription,
  type PushDeliveryPort,
} from "../../../src/server/use-cases/notifications";
import { PRIMARY_JAR_ID } from "../../../src/shared/domain/jars/jar";
import type { PushSubscriptionRecord } from "../../../src/shared/domain/notifications/notification-event";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import type {
  HouseholdRepository,
  MultiJarRepository,
  MultiJarUnitOfWork,
} from "../../../src/server/use-cases/household-repository";

const subscriptionListSchema = v.object({
  subscriptions: v.array(
    v.object({
      memberId: v.string(),
      endpoint: v.string(),
      enabledEvents: v.array(v.string()),
      mutedJarIds: v.array(v.string()),
      quietStartMinutes: v.nullable(v.number()),
      quietEndMinutes: v.nullable(v.number()),
      timezone: v.nullable(v.string()),
    }),
  ),
});

function createInMemoryPushUow(stored: Map<string, PushSubscriptionRecord>): MultiJarUnitOfWork {
  const jarMembers = [
    { jarId: PRIMARY_JAR_ID, memberId: "member_a", role: "owner" as const, createdAt: 1 },
    { jarId: PRIMARY_JAR_ID, memberId: "member_b", role: "earner" as const, createdAt: 1 },
  ];
  const primaryJar = {
    id: PRIMARY_JAR_ID,
    ownerMemberId: "member_a",
    earnerMemberId: "member_b",
    balance: 0,
    keyFingerprint: "11223344556677889900aabbccddeeff",
    encryptedProfile: { v: 1 as const, iv: "cHJvZl9pdg", ct: "cHJvZl9jdA" },
    timezone: "UTC",
    status: "active" as const,
    pausedAt: null,
    pinnedRewardId: null,
    version: 1,
    createdAt: 1,
    updatedAt: 1,
  };

  const householdUow: MultiJarUnitOfWork = {
    run<T>(work: (repo: HouseholdRepository) => T): T {
      const repo: HouseholdRepository = {
        get: () => null,
        save: () => undefined,
        appendActivity: () => {
          throw new Error("unused");
        },
        listActivity: () => [],
        getActivityEntry: () => null,
        hasReversalForEntry: () => false,
        setActivityReaction: () => undefined,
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
        listCustomThemes: () => [],
        getCustomTheme: () => null,
        saveCustomTheme: () => undefined,
        deleteCustomTheme: () => false,
        listPushSubscriptions: (memberId) =>
          Array.from(stored.values()).filter(
            (s) => memberId === undefined || s.memberId === memberId,
          ),
        upsertPushSubscription: (sub) => {
          stored.set(sub.endpoint, {
            ...sub,
            enabledEvents: [...sub.enabledEvents],
            mutedJarIds: [...sub.mutedJarIds],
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
    runMultiJar<T>(work: (repo: MultiJarRepository) => T): T {
      const repo: MultiJarRepository = {
        listMembers: () => [],
        getMemberById: () => null,
        getMemberByEmail: () => null,
        saveMember: () => undefined,
        countActiveAdmins: () => 1,
        listJarsForMember: () => [],
        getJar: (jarId) => (jarId === PRIMARY_JAR_ID ? primaryJar : null),
        saveJar: () => undefined,
        deleteJar: () => false,
        listJarMembers: (jarId) => (jarId === PRIMARY_JAR_ID ? jarMembers : []),
        getJarMember: (jarId, memberId) =>
          jarMembers.find((m) => m.jarId === jarId && m.memberId === memberId) ?? null,
        saveJarMember: () => undefined,
        deleteJarMember: () => false,
        swapJarOwnerAndEarner: () => undefined,
        listPushSubscriptionsForMembers: (memberIds) =>
          Array.from(stored.values()).filter((s) => memberIds.includes(s.memberId)),
      };
      return work(repo);
    },
    forJar() {
      return householdUow;
    },
  };
  return householdUow;
}

describe("Story 4.1: Locally Decrypted VAPID Web Push, Quiet Hours & Per-Device Discreet Mode", () => {
  const FINGERPRINT = "11223344556677889900aabbccddeeff";
  const PROFILE_ENV: CipherEnvelope = { v: 1, iv: "cHJvZl9pdg", ct: "cHJvZl9jdA" };
  const PUSH_ENV: CipherEnvelope = { v: 1, iv: "cHVzaF9pdg", ct: "cHVzaF9jdA" };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("registers, updates enabled_events and quiet hours, and unregisters push subscriptions via Worker API", async () => {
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
          mutedJarIds: ["jar-muted-example"],
          quietStartMinutes: 22 * 60,
          quietEndMinutes: 7 * 60,
          timezone: "America/Los_Angeles",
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
    expect(listed.subscriptions[0]).toEqual({
      memberId: "member_b",
      endpoint: "https://web.push.apple.com/Q12345",
      enabledEvents: ["quest_approved", "points_adjusted"],
      mutedJarIds: ["jar-muted-example"],
      quietStartMinutes: 1320,
      quietEndMinutes: 420,
      timezone: "America/Los_Angeles",
    });

    const invalidQuietRes = await app.request(
      "http://example.com/api/push/subscriptions",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({
          endpoint: "https://web.push.apple.com/Q12345",
          p256dh: "test-p256dh-public-key-placeholder",
          auth: "test-auth-token-placeholder",
          enabledEvents: ["quest_approved"],
          quietStartMinutes: 1320,
          quietEndMinutes: null,
          timezone: "America/Los_Angeles",
        }),
      },
      testEnv,
    );
    expect(invalidQuietRes.status).toBe(400);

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
    const stubId = env.HOUSEHOLD_DO.idFromName("push-filter-prune-test");
    const app = createWorkerApp();
    const testEnv = createDevEnv();
    expect(stubId).toBeDefined();

    const stored = new Map<string, PushSubscriptionRecord>();
    const uow = createInMemoryPushUow(stored);

    registerPushSubscription(
      uow,
      {
        actor: "member_b",
        id: "sub-active",
        endpoint: "https://push.example.com/active",
        p256dh: "BActiveKey",
        auth: "AuthActive",
        enabledEvents: ["quest_approved"],
      },
      1000,
    );
    registerPushSubscription(
      uow,
      {
        actor: "member_b",
        id: "sub-expired",
        endpoint: "https://push.example.com/expired",
        p256dh: "BExpiredKey",
        auth: "AuthExpired",
        enabledEvents: ["quest_approved", "role_swapped"],
      },
      1000,
    );

    const deliveredTo: string[] = [];
    const delivery: PushDeliveryPort = {
      sendEncryptedPush(subscription) {
        deliveredTo.push(subscription.endpoint);
        if (subscription.endpoint === "https://push.example.com/expired") {
          return Promise.resolve("expired");
        }
        return Promise.resolve("delivered");
      },
    };

    const nowMs = Date.UTC(2026, 11, 1, 15, 0, 0);
    const mutedResult = await dispatchJarEncryptedPush(
      uow,
      delivery,
      {
        jarId: PRIMARY_JAR_ID,
        actorMemberId: "member_a",
        eventId: "evt-muted",
        eventType: "reward_redeemed",
        encryptedEnvelope: PUSH_ENV,
      },
      nowMs,
    );
    expect(mutedResult).toEqual({ sent: 0, pruned: 0, skipped: 2 });
    expect(deliveredTo).toHaveLength(0);

    const activeResult = await dispatchJarEncryptedPush(
      uow,
      delivery,
      {
        jarId: PRIMARY_JAR_ID,
        actorMemberId: "member_a",
        eventId: "evt-approved",
        eventType: "quest_approved",
        encryptedEnvelope: PUSH_ENV,
      },
      nowMs,
    );
    expect(activeResult).toEqual({ sent: 1, pruned: 1, skipped: 0 });
    expect(stored.has("https://push.example.com/expired")).toBe(false);
    expect(stored.has("https://push.example.com/active")).toBe(true);

    const cfgRes = await app.request(
      "http://example.com/api/push/config",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    expect(cfgRes.status).toBe(200);
  });

  it("skips a device inside 22:00-07:00 quiet hours server-side while delivering to a second device outside quiet hours", async () => {
    const stored = new Map<string, PushSubscriptionRecord>();
    const uow = createInMemoryPushUow(stored);

    registerPushSubscription(
      uow,
      {
        actor: "member_b",
        id: "sub-sleeping",
        endpoint: "https://push.example.com/sleeping",
        p256dh: "BSleepKey",
        auth: "AuthSleep",
        enabledEvents: ["quest_approved"],
        quietStartMinutes: 22 * 60,
        quietEndMinutes: 7 * 60,
        timezone: "UTC",
      },
      1000,
    );

    const deliveredTo: string[] = [];
    const delivery: PushDeliveryPort = {
      sendEncryptedPush(subscription) {
        deliveredTo.push(subscription.endpoint);
        return Promise.resolve("delivered");
      },
    };

    const quietNowMs = Date.UTC(2026, 11, 1, 23, 30, 0);
    const quietOnly = await dispatchJarEncryptedPush(
      uow,
      delivery,
      {
        jarId: PRIMARY_JAR_ID,
        actorMemberId: "member_a",
        eventId: "evt-quiet-only",
        eventType: "quest_approved",
        encryptedEnvelope: PUSH_ENV,
      },
      quietNowMs,
    );
    expect(quietOnly).toEqual({ sent: 0, pruned: 0, skipped: 1 });
    expect(deliveredTo).toEqual([]);

    registerPushSubscription(
      uow,
      {
        actor: "member_b",
        id: "sub-awake",
        endpoint: "https://push.example.com/awake",
        p256dh: "BAwakeKey",
        auth: "AuthAwake",
        enabledEvents: ["quest_approved"],
        quietStartMinutes: 22 * 60,
        quietEndMinutes: 7 * 60,
        timezone: "America/Los_Angeles",
      },
      2000,
    );

    const mixedResult = await dispatchJarEncryptedPush(
      uow,
      delivery,
      {
        jarId: PRIMARY_JAR_ID,
        actorMemberId: "member_a",
        eventId: "evt-mixed",
        eventType: "quest_approved",
        encryptedEnvelope: PUSH_ENV,
      },
      quietNowMs,
    );
    expect(mixedResult).toEqual({ sent: 1, pruned: 0, skipped: 1 });
    expect(deliveredTo).toEqual(["https://push.example.com/awake"]);
  });
});
