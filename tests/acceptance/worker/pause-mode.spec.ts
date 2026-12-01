import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { SqliteHouseholdUnitOfWork } from "../../../src/server/cloudflare/sqlite-household-repository";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import {
  getSyncState,
  initializeHousehold,
  setPauseMode,
} from "../../../src/server/use-cases/household";
import { completeQuest, createQuest, listQuests } from "../../../src/server/use-cases/quests";
import { householdStateDtoSchema } from "../../../src/shared/contracts/wire-schemas";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";

describe("Vacation / Streak Pause Mode", () => {
  const FINGERPRINT = "00112233445566778899aabbccddeeff";
  const PROFILE_ENV: CipherEnvelope = { v: 1, iv: "cHJvZl9pdg", ct: "cHJvZl9jdA" };
  const QUEST_ENV: CipherEnvelope = { v: 1, iv: "cXVlc3RfaXY", ct: "cXVlc3RfY3Q" };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("enforces Assigner-only access on PATCH /api/household/pause and persists pausedAt", async () => {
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
    const initialized = v.parse(householdStateDtoSchema, await initRes.json());
    expect(initialized.initialized).toBe(true);
    if (initialized.initialized) {
      expect(initialized.household.pausedAt).toBeNull();
    }

    const earnerAttempt = await app.request(
      "http://example.com/api/household/pause",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({ paused: true }),
      },
      testEnv,
    );
    expect(earnerAttempt.status).toBe(403);

    const pauseRes = await app.request(
      "http://example.com/api/household/pause",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({ paused: true }),
      },
      testEnv,
    );
    expect(pauseRes.status).toBe(200);
    const pausedState = v.parse(householdStateDtoSchema, await pauseRes.json());
    expect(pausedState.initialized).toBe(true);
    if (pausedState.initialized) {
      expect(pausedState.household.pausedAt).toEqual(expect.any(Number));
    }

    const resumeRes = await app.request(
      "http://example.com/api/household/pause",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({ paused: false }),
      },
      testEnv,
    );
    expect(resumeRes.status).toBe(200);
    const resumedState = v.parse(householdStateDtoSchema, await resumeRes.json());
    expect(resumedState.initialized).toBe(true);
    if (resumedState.initialized) {
      expect(resumedState.household.pausedAt).toBeNull();
    }
  });

  it("freezes recurring quest streaks in SQLite across multi-day vacation and increments cleanly on resume", async () => {
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("pause-mode-streak-e2e"));
    const outcome = await runInDurableObject(stub, (_instance, state) => {
      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      const day1 = Date.UTC(2026, 10, 28, 12, 0, 0);
      const day2 = Date.UTC(2026, 10, 29, 12, 0, 0);
      const pauseAt = Date.UTC(2026, 10, 30, 8, 0, 0);
      const midVacation = Date.UTC(2026, 11, 3, 12, 0, 0);
      const resumeAt = Date.UTC(2026, 11, 6, 10, 0, 0);

      initializeHousehold(
        uow,
        {
          assignerSlot: "member_a",
          keyFingerprint: FINGERPRINT,
          encryptedProfile: PROFILE_ENV,
          timezone: "UTC",
        },
        day1,
      );

      createQuest(
        uow,
        {
          actor: "member_a",
          id: "q-daily",
          encryptedPayload: QUEST_ENV,
          points: 10,
          requiresApproval: false,
          recurrence: { type: "daily" },
        },
        day1,
      );

      completeQuest(
        uow,
        {
          actor: "member_b",
          questId: "q-daily",
          entryId: "e-1",
          submissionId: "s-1",
          encryptedNote: null,
          encryptedActivityMeta: null,
          idempotencyKey: "k-1",
        },
        day1,
      );
      completeQuest(
        uow,
        {
          actor: "member_b",
          questId: "q-daily",
          entryId: "e-2",
          submissionId: "s-2",
          encryptedNote: null,
          encryptedActivityMeta: null,
          idempotencyKey: "k-2",
        },
        day2,
      );

      setPauseMode(uow, { actor: "member_a", paused: true }, pauseAt);

      // Sync & list during vacation do NOT reset streak or advance cycle
      const midSync = getSyncState(uow, midVacation);
      const midList = listQuests(uow, midVacation);

      // Resume after a week away -> cycle advances to Dec 6, streak preserved at 2
      setPauseMode(uow, { actor: "member_a", paused: false }, resumeAt);
      const afterResumeList = listQuests(uow, resumeAt);

      // Completing on Dec 6 increments streak from 2 -> 3
      const completedAfterResume = completeQuest(
        uow,
        {
          actor: "member_b",
          questId: "q-daily",
          entryId: "e-3",
          submissionId: "s-3",
          encryptedNote: null,
          encryptedActivityMeta: null,
          idempotencyKey: "k-3",
        },
        resumeAt + 1000,
      );

      return {
        midSyncQuest: midSync.initialized ? midSync.quests[0] : null,
        midListQuest: midList.quests[0] ?? null,
        afterResumeQuest: afterResumeList.quests[0] ?? null,
        completedQuest: completedAfterResume.quest,
      };
    });

    expect(outcome.midSyncQuest?.streakCount).toBe(2);
    expect(outcome.midSyncQuest?.currentCycleKey).toBe("2026-11-29");
    expect(outcome.midListQuest?.streakCount).toBe(2);
    expect(outcome.afterResumeQuest?.status).toBe("open");
    expect(outcome.afterResumeQuest?.currentCycleKey).toBe("2026-12-06");
    expect(outcome.afterResumeQuest?.streakCount).toBe(2);
    expect(outcome.completedQuest.streakCount).toBe(3);
  });
});
