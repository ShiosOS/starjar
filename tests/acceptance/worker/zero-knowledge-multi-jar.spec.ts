import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createWebCryptoCipher } from "../../../src/client/adapters/web-crypto-cipher";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";

const MULTI_JAR_CANARIES = {
  jarAOwner: "CANARY_JARA_OWNER_2001",
  jarAEarner: "CANARY_JARA_EARNER_2002",
  jarAAssigner: "CANARY_JARA_ASSIGNER_2003",
  jarAEarnerRole: "CANARY_JARA_EARNER_ROLE_2004",
  jarACurrency: "CANARY_JARA_CURRENCY_2005",
  jarAQuestTitle: "CANARY_JARA_QUEST_2006",
  jarAQuestDesc: "CANARY_JARA_QUEST_DESC_2007",
  jarBOwner: "CANARY_JARB_OWNER_2101",
  jarBEarner: "CANARY_JARB_EARNER_2102",
  jarBAssigner: "CANARY_JARB_ASSIGNER_2103",
  jarBEarnerRole: "CANARY_JARB_EARNER_ROLE_2104",
  jarBCurrency: "CANARY_JARB_CURRENCY_2105",
  jarBQuestTitle: "CANARY_JARB_QUEST_2106",
  jarBRuleTitle: "CANARY_JARB_RULE_2107",
  jarBRewardTitle: "CANARY_JARB_REWARD_2108",
  jarBBonusNote: "CANARY_JARB_BONUS_2109",
};

const ALL_CANARIES: readonly string[] = Object.values(MULTI_JAR_CANARIES);

describe("Multi-Jar zero-knowledge cryptographic isolation", () => {
  it("isolates ciphertexts across multiple Jars by key and Jar-bound AAD with zero plaintext leaks", async () => {
    const cipher = createWebCryptoCipher();
    const keyA = cipher.generateRawKey();
    const keyB = cipher.generateRawKey();
    const fingerprintA = await cipher.computeFingerprint(keyA);
    const fingerprintB = await cipher.computeFingerprint(keyB);
    const app = createWorkerApp();
    const testEnv: WorkerEnv = {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };

    const capturedHttpRequests: string[] = [];
    const capturedHttpResponses: string[] = [];
    const capturedWsFrames: string[] = [];

    async function sendJson(
      path: string,
      options: {
        readonly method: "GET" | "POST";
        readonly member: "member_a" | "member_b";
        readonly body?: unknown;
        readonly idempotencyKey?: string;
      },
    ): Promise<Response> {
      const headers: Record<string, string> = { "X-Dev-Member": options.member };
      if (options.idempotencyKey !== undefined) {
        headers["Idempotency-Key"] = options.idempotencyKey;
      }
      let serializedBody: string | undefined;
      if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
        serializedBody = JSON.stringify(options.body);
        capturedHttpRequests.push(`${options.method} ${path} :: ${serializedBody}`);
      }
      const res = await app.request(
        `http://example.com${path}`,
        serializedBody !== undefined
          ? { method: options.method, headers, body: serializedBody }
          : { method: options.method, headers },
        testEnv,
      );
      const cloneText = await res.clone().text();
      capturedHttpResponses.push(`${options.method} ${path} -> ${res.status} :: ${cloneText}`);
      return res;
    }

    const jarAProfileEnv = await cipher.encryptJson(
      keyA,
      { jarId: "jar-primary", entity: "household", id: "primary", field: "profile" },
      {
        memberAName: MULTI_JAR_CANARIES.jarAOwner,
        memberBName: MULTI_JAR_CANARIES.jarAEarner,
        assignerRoleLabel: MULTI_JAR_CANARIES.jarAAssigner,
        earnerRoleLabel: MULTI_JAR_CANARIES.jarAEarnerRole,
        currencyName: MULTI_JAR_CANARIES.jarACurrency,
        currencyEmoji: "✨",
      },
    );
    expect(
      (
        await sendJson("/api/household/init", {
          method: "POST",
          member: "member_a",
          body: {
            assignerSlot: "member_a",
            keyFingerprint: fingerprintA,
            encryptedProfile: jarAProfileEnv,
            timezone: "UTC",
          },
        })
      ).status,
    ).toBe(201);

    const wsRes = await app.request(
      "http://example.com/api/ws?devMember=member_b",
      { headers: { Upgrade: "websocket" } },
      testEnv,
    );
    expect(wsRes.status).toBe(101);
    const ws = wsRes.webSocket;
    if (ws === null) {
      throw new Error("Expected WebSocket upgrade.");
    }
    ws.accept();
    ws.addEventListener("message", (event) => {
      capturedWsFrames.push(typeof event.data === "string" ? event.data : "[binary]");
    });

    const jarBId = "jar-charlie";
    const jarBProfileEnv = await cipher.encryptJson(
      keyB,
      { jarId: jarBId, entity: "household", id: "primary", field: "profile" },
      {
        memberAName: MULTI_JAR_CANARIES.jarBOwner,
        memberBName: MULTI_JAR_CANARIES.jarBEarner,
        assignerRoleLabel: MULTI_JAR_CANARIES.jarBAssigner,
        earnerRoleLabel: MULTI_JAR_CANARIES.jarBEarnerRole,
        currencyName: MULTI_JAR_CANARIES.jarBCurrency,
        currencyEmoji: "🌟",
      },
    );
    expect(
      (
        await sendJson("/api/jars", {
          method: "POST",
          member: "member_a",
          body: {
            id: jarBId,
            earnerEmail: "charlie@family.test",
            keyFingerprint: fingerprintB,
            encryptedProfile: jarBProfileEnv,
            timezone: "UTC",
          },
        })
      ).status,
    ).toBe(201);

    const jarAQuestEnv = await cipher.encryptJson(
      keyA,
      { jarId: "jar-primary", entity: "quest", id: "zk-mj-q-a", field: "payload" },
      { title: MULTI_JAR_CANARIES.jarAQuestTitle, description: MULTI_JAR_CANARIES.jarAQuestDesc },
    );
    expect(
      (
        await sendJson("/api/jars/jar-primary/quests", {
          method: "POST",
          member: "member_a",
          body: {
            id: "zk-mj-q-a",
            encryptedPayload: jarAQuestEnv,
            points: 10,
            requiresApproval: false,
            recurrence: { type: "daily" },
          },
        })
      ).status,
    ).toBe(201);

    const jarBQuestEnv = await cipher.encryptJson(
      keyB,
      { jarId: jarBId, entity: "quest", id: "zk-mj-q-b", field: "payload" },
      { title: MULTI_JAR_CANARIES.jarBQuestTitle, description: "" },
    );
    expect(
      (
        await sendJson(`/api/jars/${jarBId}/quests`, {
          method: "POST",
          member: "member_a",
          body: {
            id: "zk-mj-q-b",
            encryptedPayload: jarBQuestEnv,
            points: 15,
            requiresApproval: true,
            recurrence: { type: "daily" },
          },
        })
      ).status,
    ).toBe(201);

    const jarBRuleEnv = await cipher.encryptJson(
      keyB,
      { jarId: jarBId, entity: "rule", id: "zk-mj-rule-b", field: "payload" },
      { title: MULTI_JAR_CANARIES.jarBRuleTitle, detail: "" },
    );
    expect(
      (
        await sendJson(`/api/jars/${jarBId}/rules`, {
          method: "POST",
          member: "member_a",
          body: {
            id: "zk-mj-rule-b",
            encryptedPayload: jarBRuleEnv,
            defaultBonusPoints: 5,
            defaultDeductionPoints: 5,
          },
        })
      ).status,
    ).toBe(201);

    const jarBRewardEnv = await cipher.encryptJson(
      keyB,
      { jarId: jarBId, entity: "reward", id: "zk-mj-rew-b", field: "payload" },
      { title: MULTI_JAR_CANARIES.jarBRewardTitle, description: "" },
    );
    expect(
      (
        await sendJson(`/api/jars/${jarBId}/rewards`, {
          method: "POST",
          member: "member_a",
          body: {
            id: "zk-mj-rew-b",
            encryptedPayload: jarBRewardEnv,
            cost: 25,
            stockRemaining: null,
            cooldownHours: null,
          },
        })
      ).status,
    ).toBe(201);

    const jarBBonusEnv = await cipher.encryptJson(
      keyB,
      { jarId: jarBId, entity: "activity", id: "zk-mj-act-b", field: "meta" },
      { note: MULTI_JAR_CANARIES.jarBBonusNote },
    );
    expect(
      (
        await sendJson(`/api/jars/${jarBId}/points/adjust`, {
          method: "POST",
          member: "member_a",
          idempotencyKey: "zk-mj-idem-b",
          body: {
            kind: "bonus",
            amount: 20,
            entryId: "zk-mj-act-b",
            encryptedMeta: jarBBonusEnv,
          },
        })
      ).status,
    ).toBe(201);

    expect((await sendJson("/api/jars", { method: "GET", member: "member_a" })).status).toBe(200);
    expect(
      (await sendJson("/api/jars/jar-primary/sync", { method: "GET", member: "member_a" })).status,
    ).toBe(200);
    expect(
      (await sendJson(`/api/jars/${jarBId}/sync`, { method: "GET", member: "member_a" })).status,
    ).toBe(200);

    await new Promise((resolve) => setTimeout(resolve, 50));
    ws.close(1000, "done");

    await expect(
      cipher.decryptJson(
        keyB,
        { jarId: "jar-primary", entity: "quest", id: "zk-mj-q-a", field: "payload" },
        jarAQuestEnv,
      ),
    ).rejects.toThrow();
    await expect(
      cipher.decryptJson(
        keyA,
        { jarId: jarBId, entity: "quest", id: "zk-mj-q-b", field: "payload" },
        jarBQuestEnv,
      ),
    ).rejects.toThrow();
    await expect(
      cipher.decryptJson(
        keyB,
        { jarId: "jar-primary", entity: "quest", id: "zk-mj-q-b", field: "payload" },
        jarBQuestEnv,
      ),
    ).rejects.toThrow();
    await expect(
      cipher.decryptJson(
        keyB,
        { jarId: "jar-delta", entity: "quest", id: "zk-mj-q-b", field: "payload" },
        jarBQuestEnv,
      ),
    ).rejects.toThrow();

    expect(
      await cipher.decryptJson(
        keyA,
        { entity: "quest", id: "zk-mj-q-a", field: "payload" },
        jarAQuestEnv,
      ),
    ).toEqual({
      title: MULTI_JAR_CANARIES.jarAQuestTitle,
      description: MULTI_JAR_CANARIES.jarAQuestDesc,
    });
    expect(
      await cipher.decryptJson(
        keyB,
        { jarId: jarBId, entity: "quest", id: "zk-mj-q-b", field: "payload" },
        jarBQuestEnv,
      ),
    ).toEqual({ title: MULTI_JAR_CANARIES.jarBQuestTitle, description: "" });

    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("household-primary"));
    const sqliteDump = await runInDurableObject(stub, (_instance, state) => {
      const tables = state.storage.sql
        .exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .toArray();
      const rowsByTable: Record<string, unknown[]> = {};
      for (const row of tables) {
        const tableName = row["name"];
        if (typeof tableName === "string") {
          rowsByTable[tableName] = state.storage.sql.exec(`SELECT * FROM "${tableName}"`).toArray();
        }
      }
      return JSON.stringify(rowsByTable);
    });

    expect(sqliteDump).toContain(jarBId);
    expect(sqliteDump).toContain("zk-mj-q-a");
    expect(sqliteDump).toContain("zk-mj-q-b");
    expect(sqliteDump).toContain("zk-mj-rule-b");
    expect(sqliteDump).toContain("zk-mj-rew-b");

    const surfaces: readonly [string, string][] = [
      ["HTTP request bodies", capturedHttpRequests.join("\n")],
      ["HTTP response bodies", capturedHttpResponses.join("\n")],
      ["WebSocket broadcast frames", capturedWsFrames.join("\n")],
      ["Durable Object SQLite storage", sqliteDump],
    ];
    for (const [surface, serialized] of surfaces) {
      for (const canary of ALL_CANARIES) {
        expect(serialized, `Plaintext canary "${canary}" leaked into ${surface}!`).not.toContain(
          canary,
        );
      }
    }
  });
});
