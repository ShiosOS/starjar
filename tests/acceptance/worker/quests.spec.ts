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

const questSnapshotSchema = v.object({
  id: v.string(),
  encryptedPayload: cipherEnvelopeSchema,
  points: v.number(),
  requiresApproval: v.boolean(),
  recurrence: v.variant("type", [
    v.object({ type: v.literal("none") }),
    v.object({ type: v.literal("daily") }),
    v.object({ type: v.literal("weekdays"), days: v.array(v.number()) }),
    v.object({ type: v.literal("weekly"), dayOfWeek: v.number() }),
    v.object({ type: v.literal("interval"), everyDays: v.number(), anchorDate: v.string() }),
  ]),
  status: v.picklist(["open", "pending_approval", "completed", "archived"]),
  currentCycleKey: v.string(),
  streakCount: v.number(),
  sortOrder: v.number(),
});

const questMutationSchema = v.object({
  quest: questSnapshotSchema,
  version: v.number(),
});

const questListSchema = v.object({
  quests: v.array(questSnapshotSchema),
});

describe("Managing One-Off & Recurring Quests", () => {
  const FINGERPRINT = "fedcba9876543210fedcba9876543210";
  const PROFILE_ENV: CipherEnvelope = {
    v: 1,
    iv: "aXZfMTIzNDU2Nzg5MDEy",
    ct: "ZW5jcnlwdGVkX3Byb2ZpbGU",
  };
  const QUEST_ENV: CipherEnvelope = {
    v: 1,
    iv: "cXVlc3RfaXZfMTIzNDU2",
    ct: "ZW5jcnlwdGVkX3F1ZXN0X3RpdGxl",
  };
  const QUEST_ENV_2: CipherEnvelope = {
    v: 1,
    iv: "cXVlc3RfaXZfOTg3NjU0",
    ct: "ZW5jcnlwdGVkX3F1ZXN0X3VwZGF0ZWQ",
  };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("allows Assigner to create, update, and archive encrypted quests while rejecting Earner mutations and non-positive points", async () => {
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
          timezone: "America/Los_Angeles",
        }),
      },
      testEnv,
    );
    expect(initRes.status).toBe(201);

    // Earner cannot create quests
    const earnerCreate = await app.request(
      "http://example.com/api/jars/jar-primary/quests",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({
          id: "quest-earner",
          encryptedPayload: QUEST_ENV,
          points: 10,
          requiresApproval: false,
          recurrence: { type: "daily" },
        }),
      },
      testEnv,
    );
    expect(earnerCreate.status).toBe(403);

    // Non-positive points rejected
    const zeroPoints = await app.request(
      "http://example.com/api/jars/jar-primary/quests",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          id: "quest-zero",
          encryptedPayload: QUEST_ENV,
          points: 0,
          requiresApproval: false,
          recurrence: { type: "none" },
        }),
      },
      testEnv,
    );
    expect(zeroPoints.status).toBe(400);

    // Assigner creates recurring weekdays quest
    const createRes = await app.request(
      "http://example.com/api/jars/jar-primary/quests",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          id: "quest-1",
          encryptedPayload: QUEST_ENV,
          points: 15,
          requiresApproval: true,
          recurrence: { type: "weekdays", days: [1, 3, 5] },
        }),
      },
      testEnv,
    );
    expect(createRes.status).toBe(201);
    const created = v.parse(questMutationSchema, await createRes.json());
    expect(created.quest.id).toBe("quest-1");
    expect(created.quest.points).toBe(15);
    expect(created.quest.requiresApproval).toBe(true);
    expect(created.quest.recurrence).toEqual({ type: "weekdays", days: [1, 3, 5] });

    // Earner sees quest in open list
    const listRes = await app.request(
      "http://example.com/api/jars/jar-primary/quests",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(listRes.status).toBe(200);
    const listed = v.parse(questListSchema, await listRes.json());
    expect(listed.quests).toHaveLength(1);
    expect(listed.quests[0]?.id).toBe("quest-1");

    // Earner cannot edit or archive
    const earnerEdit = await app.request(
      "http://example.com/api/jars/jar-primary/quests/quest-1",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({
          encryptedPayload: QUEST_ENV_2,
          points: 20,
          requiresApproval: false,
          recurrence: { type: "daily" },
        }),
      },
      testEnv,
    );
    expect(earnerEdit.status).toBe(403);

    const earnerArchive = await app.request(
      "http://example.com/api/jars/jar-primary/quests/quest-1/archive",
      {
        method: "POST",
        headers: { "X-Dev-Member": "member_b" },
      },
      testEnv,
    );
    expect(earnerArchive.status).toBe(403);

    // Assigner updates quest to interval recurrence
    const editRes = await app.request(
      "http://example.com/api/jars/jar-primary/quests/quest-1",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          encryptedPayload: QUEST_ENV_2,
          points: 25,
          requiresApproval: false,
          recurrence: { type: "interval", everyDays: 3, anchorDate: "2026-11-30" },
        }),
      },
      testEnv,
    );
    expect(editRes.status).toBe(200);
    const edited = v.parse(questMutationSchema, await editRes.json());
    expect(edited.quest.points).toBe(25);
    expect(edited.quest.recurrence).toEqual({
      type: "interval",
      everyDays: 3,
      anchorDate: "2026-11-30",
    });

    // Assigner archives quest -> hidden from default active list
    const archiveRes = await app.request(
      "http://example.com/api/jars/jar-primary/quests/quest-1/archive",
      {
        method: "POST",
        headers: { "X-Dev-Member": "member_a" },
      },
      testEnv,
    );
    expect(archiveRes.status).toBe(200);
    const archived = v.parse(questMutationSchema, await archiveRes.json());
    expect(archived.quest.status).toBe("archived");

    const afterArchiveList = await app.request(
      "http://example.com/api/jars/jar-primary/quests",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(afterArchiveList.status).toBe(200);
    expect(v.parse(questListSchema, await afterArchiveList.json()).quests).toHaveLength(0);
  });
});
