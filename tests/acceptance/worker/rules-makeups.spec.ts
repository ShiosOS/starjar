import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import {
  houseRuleListDtoSchema,
  makeupActionResponseSchema,
  makeupListDtoSchema,
} from "../../../src/shared/contracts/wire-schemas";

const SAMPLE_ENV = {
  v: 1 as const,
  iv: "c2FtcGxlX2l2XzEyMzQ",
  ct: "ZW5jcnlwdGVkX3BheWxvYWQ",
};

describe("Worker + SQLite DO House Rules and Make-Ups acceptance", () => {
  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("enforces role permissions and persists House Rules and Make-Up sign-off end-to-end", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    const initRes = await app.request(
      "http://example.com/api/household/init",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          assignerSlot: "member_a",
          keyFingerprint: "0123456789abcdef0123456789abcdef",
          encryptedProfile: SAMPLE_ENV,
          timezone: "UTC",
        }),
      },
      testEnv,
    );
    expect(initRes.status).toBe(201);

    // Earner cannot create a House Rule
    const deniedRuleRes = await app.request(
      "http://example.com/api/rules",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
        body: JSON.stringify({
          id: "rule-denied",
          encryptedPayload: SAMPLE_ENV,
          defaultBonusPoints: 5,
          defaultDeductionPoints: 5,
        }),
      },
      testEnv,
    );
    expect(deniedRuleRes.status).toBe(403);

    // Organizer creates, updates, and reads House Rule
    const createRuleRes = await app.request(
      "http://example.com/api/rules",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          id: "rule-1",
          encryptedPayload: SAMPLE_ENV,
          defaultBonusPoints: 5,
          defaultDeductionPoints: 10,
        }),
      },
      testEnv,
    );
    expect(createRuleRes.status).toBe(201);

    const patchRuleRes = await app.request(
      "http://example.com/api/rules/rule-1",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          encryptedPayload: SAMPLE_ENV,
          defaultBonusPoints: 10,
          defaultDeductionPoints: 10,
        }),
      },
      testEnv,
    );
    expect(patchRuleRes.status).toBe(200);

    const listRulesRes = await app.request(
      "http://example.com/api/rules",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(listRulesRes.status).toBe(200);
    const rulesJson = v.parse(houseRuleListDtoSchema, await listRulesRes.json());
    expect(rulesJson.rules).toHaveLength(1);
    expect(rulesJson.rules[0]?.defaultBonusPoints).toBe(10);

    // Organizer creates a Make-Up task restoring 5 points
    const createMakeupRes = await app.request(
      "http://example.com/api/makeups",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          id: "makeup-1",
          ruleId: "rule-1",
          encryptedPayload: SAMPLE_ENV,
          pointsRestored: 5,
        }),
      },
      testEnv,
    );
    expect(createMakeupRes.status).toBe(201);

    // Organizer cannot mark Make-Up done (Earner only)
    const deniedDoneRes = await app.request(
      "http://example.com/api/makeups/makeup-1/submit",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({ encryptedNote: null }),
      },
      testEnv,
    );
    expect(deniedDoneRes.status).toBe(403);

    // Earner submits Make-Up done -> Organizer sends back -> Earner resubmits -> Organizer signs off idempotently
    expect(
      (
        await app.request(
          "http://example.com/api/makeups/makeup-1/submit",
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
            body: JSON.stringify({ encryptedNote: SAMPLE_ENV }),
          },
          testEnv,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await app.request(
          "http://example.com/api/makeups/makeup-1/send-back",
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
            body: JSON.stringify({ encryptedFeedbackNote: SAMPLE_ENV }),
          },
          testEnv,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await app.request(
          "http://example.com/api/makeups/makeup-1/submit",
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Dev-Member": "member_b" },
            body: JSON.stringify({ encryptedNote: null }),
          },
          testEnv,
        )
      ).status,
    ).toBe(200);

    const signOff1 = await app.request(
      "http://example.com/api/makeups/makeup-1/sign-off",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-makeup-signoff-1",
        },
        body: JSON.stringify({
          entryId: "entry-makeup-1",
          encryptedActivityMeta: SAMPLE_ENV,
        }),
      },
      testEnv,
    );
    expect(signOff1.status).toBe(200);

    // Replayed idempotent sign-off does not double-credit points
    const signOff2 = await app.request(
      "http://example.com/api/makeups/makeup-1/sign-off",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-makeup-signoff-1",
        },
        body: JSON.stringify({
          entryId: "entry-makeup-1",
          encryptedActivityMeta: SAMPLE_ENV,
        }),
      },
      testEnv,
    );
    expect(signOff2.status).toBe(200);
    const signOffJson = v.parse(makeupActionResponseSchema, await signOff2.json());
    expect(signOffJson.household.balance).toBe(5);
    expect(signOffJson.makeup.status).toBe("cleared");

    // Active makeups list is now empty
    const listMakeupsRes = await app.request(
      "http://example.com/api/makeups",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    const makeupsJson = v.parse(makeupListDtoSchema, await listMakeupsRes.json());
    expect(makeupsJson.makeups).toHaveLength(0);

    // Organizer deletes rule
    expect(
      (
        await app.request(
          "http://example.com/api/rules/rule-1",
          {
            method: "DELETE",
            headers: { "X-Dev-Member": "member_a" },
          },
          testEnv,
        )
      ).status,
    ).toBe(200);
  });
});
