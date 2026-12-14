import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import { houseRuleListDtoSchema } from "../../../src/shared/contracts/wire-schemas";

const SAMPLE_ENV = {
  v: 1 as const,
  iv: "c2FtcGxlX2l2XzEyMzQ",
  ct: "ZW5jcnlwdGVkX3BheWxvYWQ",
};

describe("Worker + SQLite DO House Rules acceptance", () => {
  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("enforces role permissions and persists House Rules end-to-end", async () => {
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
      "http://example.com/api/jars/jar-primary/rules",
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
      "http://example.com/api/jars/jar-primary/rules",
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
      "http://example.com/api/jars/jar-primary/rules/rule-1",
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
      "http://example.com/api/jars/jar-primary/rules",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(listRulesRes.status).toBe(200);
    const rulesJson = v.parse(houseRuleListDtoSchema, await listRulesRes.json());
    expect(rulesJson.rules).toHaveLength(1);
    expect(rulesJson.rules[0]?.defaultBonusPoints).toBe(10);

    // Organizer deletes rule
    expect(
      (
        await app.request(
          "http://example.com/api/jars/jar-primary/rules/rule-1",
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
