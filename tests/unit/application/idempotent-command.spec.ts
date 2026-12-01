import * as v from "valibot";
import { describe, expect, it } from "vitest";
import type {
  HouseholdRepository,
  HouseholdUnitOfWork,
  StoredIdempotencyRecord,
} from "../../../src/server/use-cases/household-repository";
import {
  IDEMPOTENCY_TTL_MS,
  runIdempotentCommand,
} from "../../../src/server/use-cases/idempotent-command";
import type { ActivityEntry } from "../../../src/shared/domain/activity/activity-entry";
import { Household } from "../../../src/shared/domain/household/household";
import { activityEntrySchema } from "../../../src/shared/contracts/wire-schemas";

interface TestPayload {
  readonly value: number;
  readonly entry: ActivityEntry;
}

function createInMemoryUow(initialHousehold: Household | null): {
  uow: HouseholdUnitOfWork;
  records: Map<string, { responseJson: string; createdAt: number }>;
} {
  let household = initialHousehold;
  const records = new Map<string, { responseJson: string; createdAt: number }>();

  const repo: HouseholdRepository = {
    get: () => household,
    save: (next) => {
      household = next;
    },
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
    listPushSubscriptions: () => [],
    upsertPushSubscription: () => undefined,
    deletePushSubscription: () => undefined,
    getIdempotentResult(key, actor): StoredIdempotencyRecord | null {
      const match = records.get(`${actor}:${key}`);
      return match === undefined ? null : { responseJson: match.responseJson };
    },
    saveIdempotentResult(key, actor, responseJson, nowMs) {
      records.set(`${actor}:${key}`, { responseJson, createdAt: nowMs });
    },
    pruneIdempotencyKeys(olderThanMs) {
      for (const [k, rec] of records.entries()) {
        if (rec.createdAt < olderThanMs) {
          records.delete(k);
        }
      }
    },
  };

  return {
    uow: { run: (work) => work(repo) },
    records,
  };
}

describe("Unified runIdempotentCommand", () => {
  const sampleHousehold = Household.initialize({
    assignerSlot: "member_a",
    keyFingerprint: "11223344556677889900aabbccddeeff",
    encryptedProfile: { v: 1, iv: "aXY", ct: "Y3Q" },
    timezone: "UTC",
    nowMs: 1_000,
  });

  const payloadSchema: v.GenericSchema<TestPayload> = v.object({
    value: v.number(),
    entry: activityEntrySchema,
  });

  it("replays valid cached results, prunes expired keys after 7 days, and rejects corrupted cached entryType values", () => {
    expect(IDEMPOTENCY_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
    const { uow, records } = createInMemoryUow(sampleHousehold);
    let executions = 0;

    const first = runIdempotentCommand<TestPayload>(uow, {
      idempotencyKey: "key-1",
      actor: "member_a",
      nowMs: 10_000,
      schema: payloadSchema,
      execute(): TestPayload {
        executions += 1;
        return {
          value: 42,
          entry: {
            seq: 1,
            id: "e1",
            entryType: "bonus_awarded",
            delta: 42,
            balanceAfter: 42,
            actorSlot: "member_a",
            refId: null,
            encryptedMeta: null,
            createdAt: 10_000,
            reactions: [],
          },
        };
      },
    });
    expect(first.replayed).toBe(false);
    expect(executions).toBe(1);

    const replay = runIdempotentCommand<TestPayload>(uow, {
      idempotencyKey: "key-1",
      actor: "member_a",
      nowMs: 10_500,
      schema: payloadSchema,
      execute(): TestPayload {
        executions += 1;
        throw new Error("should not execute on replay");
      },
    });
    expect(replay.replayed).toBe(true);
    expect(replay.value).toBe(42);
    expect(executions).toBe(1);

    records.set("member_a:key-corrupt", {
      createdAt: 10_000,
      responseJson: JSON.stringify({
        value: 99,
        entry: {
          seq: 2,
          id: "e2",
          entryType: "not_a_real_activity_type",
          delta: 1,
          balanceAfter: 1,
          actorSlot: "member_a",
          refId: null,
          encryptedMeta: null,
          createdAt: 10_000,
          reactions: [],
        },
      }),
    });

    const recovered = runIdempotentCommand<TestPayload>(uow, {
      idempotencyKey: "key-corrupt",
      actor: "member_a",
      nowMs: 10_600,
      schema: payloadSchema,
      execute(): TestPayload {
        executions += 1;
        return {
          value: 7,
          entry: {
            seq: 3,
            id: "e3",
            entryType: "points_deducted",
            delta: -7,
            balanceAfter: 35,
            actorSlot: "member_a",
            refId: null,
            encryptedMeta: null,
            createdAt: 10_600,
            reactions: [],
          },
        };
      },
    });
    expect(recovered.replayed).toBe(false);
    expect(recovered.value).toBe(7);

    const afterTtl = runIdempotentCommand<TestPayload>(uow, {
      idempotencyKey: "key-1",
      actor: "member_a",
      nowMs: 10_000 + IDEMPOTENCY_TTL_MS + 1,
      schema: payloadSchema,
      execute(): TestPayload {
        executions += 1;
        return {
          value: 100,
          entry: {
            seq: 4,
            id: "e4",
            entryType: "bonus_awarded",
            delta: 100,
            balanceAfter: 135,
            actorSlot: "member_a",
            refId: null,
            encryptedMeta: null,
            createdAt: 10_000 + IDEMPOTENCY_TTL_MS + 1,
            reactions: [],
          },
        };
      },
    });
    expect(afterTtl.replayed).toBe(false);
    expect(afterTtl.value).toBe(100);
  });
});
