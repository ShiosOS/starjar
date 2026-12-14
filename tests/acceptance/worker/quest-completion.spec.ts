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

const questStateSchema = v.object({
  id: v.string(),
  status: v.picklist(["open", "pending_approval", "completed", "archived"]),
  streakCount: v.number(),
  pendingNoteEnc: v.nullable(cipherEnvelopeSchema),
  lastRejectionNoteEnc: v.nullable(cipherEnvelopeSchema),
});

const completionResponseSchema = v.object({
  household: v.object({
    balance: v.number(),
    version: v.number(),
  }),
  quest: questStateSchema,
  entry: v.nullable(
    v.object({
      id: v.string(),
      entryType: v.picklist(["quest_completed", "quest_approved"]),
      delta: v.number(),
      balanceAfter: v.number(),
      refId: v.nullable(v.string()),
    }),
  ),
});

describe("Completing Quests, Approval Flow & Streaks", () => {
  const FINGERPRINT = "00112233445566778899aabbccddeeff";
  const PROFILE_ENV: CipherEnvelope = { v: 1, iv: "aXZfMTIzNDU2", ct: "cHJvZmlsZQ" };
  const QUEST_ENV: CipherEnvelope = { v: 1, iv: "cXVlc3RfaXY", ct: "cXVlc3RfY3Q" };
  const CHECKIN_NOTE: CipherEnvelope = { v: 1, iv: "Y2hlY2tpbl9pdg", ct: "Y2hlY2tpbl9jdA" };
  const REJECT_NOTE: CipherEnvelope = { v: 1, iv: "cmVqZWN0X2l2", ct: "cmVqZWN0X2N0" };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("credits direct quests immediately, enforces approval/rejection flow, protects roles, and deduplicates retries", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    // Initialize household with Member A as Assigner, Member B as Earner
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

    // Create direct quest (+10) and approval quest (+25)
    const directCreate = await app.request(
      "http://example.com/api/jars/jar-primary/quests",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          id: "q-direct",
          encryptedPayload: QUEST_ENV,
          points: 10,
          requiresApproval: false,
          recurrence: { type: "daily" },
        }),
      },
      testEnv,
    );
    expect(directCreate.status).toBe(201);

    const approvalCreate = await app.request(
      "http://example.com/api/jars/jar-primary/quests",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          id: "q-approval",
          encryptedPayload: QUEST_ENV,
          points: 25,
          requiresApproval: true,
          recurrence: { type: "daily" },
        }),
      },
      testEnv,
    );
    expect(approvalCreate.status).toBe(201);

    // Assigner cannot complete a quest
    const assignerComplete = await app.request(
      "http://example.com/api/jars/jar-primary/quests/q-direct/complete",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-assigner-denied",
        },
        body: JSON.stringify({
          entryId: "e-denied",
          submissionId: "s-denied",
          encryptedNote: null,
          encryptedActivityMeta: null,
        }),
      },
      testEnv,
    );
    expect(assignerComplete.status).toBe(403);

    // Earner completes direct quest -> credits +10 immediately + streak = 1 + deduplicates retry
    const directCompleteInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Dev-Member": "member_b",
        "Idempotency-Key": "idem-direct-1",
      },
      body: JSON.stringify({
        entryId: "entry-direct-1",
        submissionId: "sub-direct-1",
        encryptedNote: CHECKIN_NOTE,
        encryptedActivityMeta: CHECKIN_NOTE,
      }),
    };
    const directRes = await app.request(
      "http://example.com/api/jars/jar-primary/quests/q-direct/complete",
      directCompleteInit,
      testEnv,
    );
    expect(directRes.status).toBe(200);
    const directBody = v.parse(completionResponseSchema, await directRes.json());
    expect(directBody.household.balance).toBe(10);
    expect(directBody.quest.status).toBe("completed");
    expect(directBody.quest.streakCount).toBe(1);
    expect(directBody.entry?.entryType).toBe("quest_completed");
    expect(directBody.entry?.delta).toBe(10);

    const directRetry = await app.request(
      "http://example.com/api/jars/jar-primary/quests/q-direct/complete",
      directCompleteInit,
      testEnv,
    );
    expect(directRetry.status).toBe(200);
    expect(v.parse(completionResponseSchema, await directRetry.json())).toEqual(directBody);

    // Earner submits approval quest -> pending_approval, balance stays 10
    const submitRes = await app.request(
      "http://example.com/api/jars/jar-primary/quests/q-approval/complete",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-submit-1",
        },
        body: JSON.stringify({
          entryId: "entry-unused",
          submissionId: "sub-app-1",
          encryptedNote: CHECKIN_NOTE,
          encryptedActivityMeta: null,
        }),
      },
      testEnv,
    );
    expect(submitRes.status).toBe(200);
    const submitBody = v.parse(completionResponseSchema, await submitRes.json());
    expect(submitBody.household.balance).toBe(10);
    expect(submitBody.quest.status).toBe("pending_approval");
    expect(submitBody.quest.pendingNoteEnc).toEqual(CHECKIN_NOTE);
    expect(submitBody.entry).toBeNull();

    // Earner cannot approve their own submission
    const earnerApprove = await app.request(
      "http://example.com/api/jars/jar-primary/quests/q-approval/approve",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-earner-approve",
        },
        body: JSON.stringify({
          entryId: "entry-earner-approve",
          encryptedActivityMeta: null,
        }),
      },
      testEnv,
    );
    expect(earnerApprove.status).toBe(403);

    // Assigner sends back with encrypted rejection note -> status returns to open, balance still 10
    const rejectRes = await app.request(
      "http://example.com/api/jars/jar-primary/quests/q-approval/reject",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
        },
        body: JSON.stringify({
          encryptedRejectionNote: REJECT_NOTE,
        }),
      },
      testEnv,
    );
    expect(rejectRes.status).toBe(200);
    const rejectBody = v.parse(completionResponseSchema, await rejectRes.json());
    expect(rejectBody.household.balance).toBe(10);
    expect(rejectBody.quest.status).toBe("open");
    expect(rejectBody.quest.lastRejectionNoteEnc).toEqual(REJECT_NOTE);

    // Earner resubmits and Assigner approves -> balance becomes 35, streak 1, quest_approved logged
    const resubmitRes = await app.request(
      "http://example.com/api/jars/jar-primary/quests/q-approval/complete",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-submit-2",
        },
        body: JSON.stringify({
          entryId: "entry-unused-2",
          submissionId: "sub-app-2",
          encryptedNote: CHECKIN_NOTE,
          encryptedActivityMeta: null,
        }),
      },
      testEnv,
    );
    expect(resubmitRes.status).toBe(200);

    const approveInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Dev-Member": "member_a",
        "Idempotency-Key": "idem-approve-1",
      },
      body: JSON.stringify({
        entryId: "entry-approve-1",
        encryptedActivityMeta: CHECKIN_NOTE,
      }),
    };
    const approveRes = await app.request(
      "http://example.com/api/jars/jar-primary/quests/q-approval/approve",
      approveInit,
      testEnv,
    );
    expect(approveRes.status).toBe(200);
    const approveBody = v.parse(completionResponseSchema, await approveRes.json());
    expect(approveBody.household.balance).toBe(35);
    expect(approveBody.quest.status).toBe("completed");
    expect(approveBody.quest.streakCount).toBe(1);
    expect(approveBody.entry?.entryType).toBe("quest_approved");
    expect(approveBody.entry?.delta).toBe(25);

    const approveRetry = await app.request(
      "http://example.com/api/jars/jar-primary/quests/q-approval/approve",
      approveInit,
      testEnv,
    );
    expect(approveRetry.status).toBe(200);
    expect(v.parse(completionResponseSchema, await approveRetry.json())).toEqual(approveBody);
  });
});
