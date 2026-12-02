import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createWebCryptoCipher } from "../../../src/client/adapters/web-crypto-cipher";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";

const CANARIES = {
  memberAName: "CANARY_MEMBER_ALPHA_991",
  memberBName: "CANARY_MEMBER_BETA_992",
  assignerLabel: "CANARY_ROLE_ASSIGNER_993",
  earnerLabel: "CANARY_ROLE_EARNER_994",
  currencyName: "CANARY_CURRENCY_STARS_995",
  bonusNote: "CANARY_BONUS_NOTE_996",
  questTitle: "CANARY_QUEST_TITLE_997",
  questDesc: "CANARY_QUEST_DESCRIPTION_998",
  questCompleteNote: "CANARY_QUEST_COMPLETION_NOTE_999",
  questRejectNote: "CANARY_QUEST_REJECTION_NOTE_1000",
  questApprovalNote: "CANARY_QUEST_APPROVAL_NOTE_1006",
  quickNoteLabel: "CANARY_QUICK_NOTE_LABEL_1007",
  houseRuleTitle: "CANARY_HOUSE_RULE_TITLE_1008",
  houseRuleDetail: "CANARY_HOUSE_RULE_DETAIL_1009",
  makeupTitle: "CANARY_MAKEUP_TITLE_1010",
  makeupNote: "CANARY_MAKEUP_NOTE_1011",
  makeupFeedback: "CANARY_MAKEUP_FEEDBACK_1012",
  rewardTitle: "CANARY_REWARD_TITLE_1001",
  rewardDesc: "CANARY_REWARD_DESCRIPTION_1002",
  fulfillNote: "CANARY_FULFILL_NOTE_1003",
  pushTitle: "CANARY_PUSH_TITLE_1004",
  pushBody: "CANARY_PUSH_BODY_1005",
  reversalNote: "CANARY_REVERSAL_NOTE_1013",
  customThemeName: "CANARY_CUSTOM_THEME_NAME_1014",
  customThemeToken: "CANARY_CUSTOM_THEME_TOKEN_1015",
} as const;

const ALL_CANARY_STRINGS: readonly string[] = Object.values(CANARIES);

function assertZeroCanaryLeak(surface: string, serialized: string): void {
  for (const canary of ALL_CANARY_STRINGS) {
    expect(serialized, `Plaintext canary "${canary}" leaked into ${surface}!`).not.toContain(
      canary,
    );
  }
}

describe("Zero-knowledge E2EE plaintext-leak acceptance guard", () => {
  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("never exposes any user-supplied plaintext canary in HTTP bodies, SQLite rows, or WebSocket frames", async () => {
    const cipher = createWebCryptoCipher();
    const rawKey = cipher.generateRawKey();
    const fingerprint = await cipher.computeFingerprint(rawKey);
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    const capturedHttpRequests: string[] = [];
    const capturedHttpResponses: string[] = [];
    const capturedWsFrames: string[] = [];

    async function sendJson(
      path: string,
      options: {
        readonly method: "GET" | "POST" | "PATCH" | "PUT";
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

    // 1. Initialize Household with encrypted profile & Quick Notes canaries
    const encryptedProfile = await cipher.encryptJson(
      rawKey,
      { entity: "household", id: "primary", field: "profile" },
      {
        memberAName: CANARIES.memberAName,
        memberBName: CANARIES.memberBName,
        assignerRoleLabel: CANARIES.assignerLabel,
        earnerRoleLabel: CANARIES.earnerLabel,
        currencyName: CANARIES.currencyName,
        currencyEmoji: "✨",
        quickNotes: [{ id: "zk-qn-1", kind: "bonus", amount: 5, label: CANARIES.quickNoteLabel }],
      },
    );
    const initRes = await sendJson("/api/household/init", {
      method: "POST",
      member: "member_a",
      body: {
        assignerSlot: "member_a",
        keyFingerprint: fingerprint,
        encryptedProfile,
        timezone: "UTC",
      },
    });
    expect(initRes.status).toBe(201);

    // 2. Open live WebSocket connection to capture every WS broadcast frame
    const wsRes = await app.request(
      "http://example.com/api/ws?devMember=member_b",
      { headers: { Upgrade: "websocket" } },
      testEnv,
    );
    expect(wsRes.status).toBe(101);
    const ws = wsRes.webSocket;
    expect(ws).not.toBeNull();
    if (ws === null) {
      throw new Error("Expected WebSocket upgrade.");
    }
    ws.accept();
    ws.addEventListener("message", (event) => {
      capturedWsFrames.push(typeof event.data === "string" ? event.data : "[binary]");
    });

    // 3. Award bonus points with encrypted note canary
    const bonusEntryId = "zk-entry-bonus";
    const encryptedBonusMeta = await cipher.encryptJson(
      rawKey,
      { entity: "activity", id: bonusEntryId, field: "meta" },
      { note: CANARIES.bonusNote },
    );
    const adjustRes = await sendJson("/api/points/adjust", {
      method: "POST",
      member: "member_a",
      idempotencyKey: "zk-idem-bonus",
      body: {
        kind: "bonus",
        amount: 100,
        entryId: bonusEntryId,
        encryptedMeta: encryptedBonusMeta,
      },
    });
    expect(adjustRes.status).toBe(201);

    // 4. Create approval-gated quest with encrypted title/description canaries
    const questId = "zk-quest-1";
    const encryptedQuestPayload = await cipher.encryptJson(
      rawKey,
      { entity: "quest", id: questId, field: "payload" },
      { title: CANARIES.questTitle, description: CANARIES.questDesc },
    );
    const createQuestRes = await sendJson("/api/quests", {
      method: "POST",
      member: "member_a",
      body: {
        id: questId,
        encryptedPayload: encryptedQuestPayload,
        points: 25,
        requiresApproval: true,
        recurrence: { type: "daily" },
      },
    });
    expect(createQuestRes.status).toBe(201);

    // 5. Member B submits quest -> Member A rejects -> Member B resubmits -> Member A approves with encouraging note canary
    const submissionId = "zk-sub-1";
    const encryptedCompleteNote = await cipher.encryptJson(
      rawKey,
      { entity: "quest", id: questId, field: "pending_note" },
      { note: CANARIES.questCompleteNote },
    );
    const completeRes = await sendJson(`/api/quests/${questId}/complete`, {
      method: "POST",
      member: "member_b",
      idempotencyKey: "zk-idem-complete",
      body: {
        entryId: "zk-entry-q1",
        submissionId,
        encryptedNote: encryptedCompleteNote,
        encryptedActivityMeta: null,
      },
    });
    expect(completeRes.status).toBe(200);

    const encryptedRejectNote = await cipher.encryptJson(
      rawKey,
      { entity: "quest", id: questId, field: "rejection_note" },
      { note: CANARIES.questRejectNote },
    );
    const rejectRes = await sendJson(`/api/quests/${questId}/reject`, {
      method: "POST",
      member: "member_a",
      body: { encryptedRejectionNote: encryptedRejectNote },
    });
    expect(rejectRes.status).toBe(200);

    const resubmitRes = await sendJson(`/api/quests/${questId}/complete`, {
      method: "POST",
      member: "member_b",
      idempotencyKey: "zk-idem-complete-2",
      body: {
        entryId: "zk-entry-q2",
        submissionId: "zk-sub-2",
        encryptedNote: null,
        encryptedActivityMeta: null,
      },
    });
    expect(resubmitRes.status).toBe(200);

    const approveEntryId = "zk-entry-approve-1";
    const encryptedApprovalNote = await cipher.encryptJson(
      rawKey,
      { entity: "quest", id: questId, field: "approval_note" },
      { note: CANARIES.questApprovalNote },
    );
    const encryptedApprovalActivityMeta = await cipher.encryptJson(
      rawKey,
      { entity: "activity", id: approveEntryId, field: "meta" },
      { note: `${CANARIES.questTitle} — ${CANARIES.questApprovalNote}` },
    );
    const approveRes = await sendJson(`/api/quests/${questId}/approve`, {
      method: "POST",
      member: "member_a",
      idempotencyKey: "zk-idem-approve-1",
      body: {
        entryId: approveEntryId,
        encryptedApprovalNote,
        encryptedActivityMeta: encryptedApprovalActivityMeta,
      },
    });
    expect(approveRes.status).toBe(200);

    // 5b. Create encrypted House Rule and Make-Up with encrypted notes/feedback canaries
    const ruleId = "zk-rule-1";
    const encryptedRulePayload = await cipher.encryptJson(
      rawKey,
      { entity: "rule", id: ruleId, field: "payload" },
      { title: CANARIES.houseRuleTitle, detail: CANARIES.houseRuleDetail },
    );
    expect(
      (
        await sendJson("/api/rules", {
          method: "POST",
          member: "member_a",
          body: {
            id: ruleId,
            encryptedPayload: encryptedRulePayload,
            defaultBonusPoints: 5,
            defaultDeductionPoints: 5,
          },
        })
      ).status,
    ).toBe(201);

    const makeupId = "zk-makeup-1";
    const encryptedMakeupPayload = await cipher.encryptJson(
      rawKey,
      { entity: "makeup", id: makeupId, field: "payload" },
      { title: CANARIES.makeupTitle, detail: "" },
    );
    expect(
      (
        await sendJson("/api/makeups", {
          method: "POST",
          member: "member_a",
          body: {
            id: makeupId,
            ruleId,
            encryptedPayload: encryptedMakeupPayload,
            pointsRestored: 5,
          },
        })
      ).status,
    ).toBe(201);

    const encryptedMakeupNote = await cipher.encryptJson(
      rawKey,
      { entity: "makeup", id: makeupId, field: "pending_note" },
      { note: CANARIES.makeupNote },
    );
    expect(
      (
        await sendJson(`/api/makeups/${makeupId}/submit`, {
          method: "POST",
          member: "member_b",
          body: { encryptedNote: encryptedMakeupNote },
        })
      ).status,
    ).toBe(200);

    const encryptedMakeupFeedback = await cipher.encryptJson(
      rawKey,
      { entity: "makeup", id: makeupId, field: "feedback_note" },
      { note: CANARIES.makeupFeedback },
    );
    expect(
      (
        await sendJson(`/api/makeups/${makeupId}/send-back`, {
          method: "POST",
          member: "member_a",
          body: { encryptedFeedbackNote: encryptedMakeupFeedback },
        })
      ).status,
    ).toBe(200);

    expect((await sendJson("/api/rules", { method: "GET", member: "member_b" })).status).toBe(200);
    expect((await sendJson("/api/makeups", { method: "GET", member: "member_b" })).status).toBe(
      200,
    );

    // 6. Create reward, redeem by Member B, fulfill by Member A with encrypted notes/snapshots
    const rewardId = "zk-reward-1";
    const encryptedRewardPayload = await cipher.encryptJson(
      rawKey,
      { entity: "reward", id: rewardId, field: "payload" },
      { title: CANARIES.rewardTitle, description: CANARIES.rewardDesc },
    );
    const createRewardRes = await sendJson("/api/rewards", {
      method: "POST",
      member: "member_a",
      body: {
        id: rewardId,
        encryptedPayload: encryptedRewardPayload,
        cost: 40,
        stockRemaining: 3,
        cooldownHours: null,
      },
    });
    expect(createRewardRes.status).toBe(201);

    // 6a. Pin reward as Earner before redeeming
    expect(
      (
        await sendJson("/api/household/pinned-reward", {
          method: "PATCH",
          member: "member_b",
          body: { rewardId },
        })
      ).status,
    ).toBe(200);

    const redemptionId = "zk-redemption-1";
    const redeemEntryId = "zk-entry-redeem";
    const encryptedSnapshot = await cipher.encryptJson(
      rawKey,
      { entity: "redemption", id: redemptionId, field: "snapshot" },
      { title: CANARIES.rewardTitle, description: CANARIES.rewardDesc },
    );
    const encryptedRedeemMeta = await cipher.encryptJson(
      rawKey,
      { entity: "activity", id: redeemEntryId, field: "meta" },
      { note: CANARIES.rewardTitle },
    );
    const redeemRes = await sendJson(`/api/rewards/${rewardId}/redeem`, {
      method: "POST",
      member: "member_b",
      idempotencyKey: "zk-idem-redeem",
      body: {
        redemptionId,
        entryId: redeemEntryId,
        encryptedSnapshot,
        encryptedActivityMeta: encryptedRedeemMeta,
      },
    });
    expect(redeemRes.status).toBe(201);

    const encryptedFulfillNote = await cipher.encryptJson(
      rawKey,
      { entity: "redemption", id: redemptionId, field: "resolved_note" },
      { note: CANARIES.fulfillNote },
    );
    const fulfillRes = await sendJson(`/api/redemptions/${redemptionId}/fulfill`, {
      method: "POST",
      member: "member_a",
      idempotencyKey: "zk-idem-fulfill",
      body: { encryptedResolvedNote: encryptedFulfillNote },
    });
    expect(fulfillRes.status).toBe(200);

    // 6b. Reverse a bonus adjustment with encrypted reversal note canary & react to an entry
    const reverseEntryId = "zk-entry-bonus-reverse";
    const encryptedReversalMeta = await cipher.encryptJson(
      rawKey,
      { entity: "activity", id: reverseEntryId, field: "meta" },
      { note: CANARIES.reversalNote },
    );
    const reverseRes = await sendJson(`/api/activity/${bonusEntryId}/reverse`, {
      method: "POST",
      member: "member_a",
      idempotencyKey: "zk-idem-reverse",
      body: {
        entryId: reverseEntryId,
        encryptedMeta: encryptedReversalMeta,
      },
    });
    expect(reverseRes.status).toBe(201);

    const reactRes = await sendJson(`/api/activity/${approveEntryId}/reaction`, {
      method: "PUT",
      member: "member_b",
      body: { reaction: "🎉" },
    });
    expect(reactRes.status).toBe(200);

    // 6c. Create and update an encrypted custom theme with name/token canaries
    const customThemeId = "zk-theme-1";
    const encryptedThemePayload = await cipher.encryptJson(
      rawKey,
      { entity: "theme", id: customThemeId, field: "payload" },
      {
        name: CANARIES.customThemeName,
        mode: "dark",
        tokens: { accent: CANARIES.customThemeToken },
      },
    );
    const createThemeRes = await sendJson("/api/themes", {
      method: "POST",
      member: "member_b",
      idempotencyKey: "zk-idem-theme-create",
      body: {
        id: customThemeId,
        encryptedPayload: encryptedThemePayload,
      },
    });
    expect(createThemeRes.status).toBe(201);

    const encryptedUpdatedThemePayload = await cipher.encryptJson(
      rawKey,
      { entity: "theme", id: customThemeId, field: "payload" },
      {
        name: `${CANARIES.customThemeName}_V2`,
        mode: "light",
        tokens: { surface: CANARIES.customThemeToken },
      },
    );
    const updateThemeRes = await sendJson(`/api/themes/${customThemeId}`, {
      method: "PUT",
      member: "member_a",
      idempotencyKey: "zk-idem-theme-update",
      body: {
        encryptedPayload: encryptedUpdatedThemePayload,
      },
    });
    expect(updateThemeRes.status).toBe(200);

    // 7. Dispatch encrypted push notification with title/body canaries
    const pushEventId = "zk-push-1";
    const encryptedPush = await cipher.encryptJson(
      rawKey,
      { entity: "push", id: pushEventId, field: "payload" },
      { title: CANARIES.pushTitle, body: CANARIES.pushBody, url: "/" },
    );
    const pushRes = await sendJson("/api/push/notify", {
      method: "POST",
      member: "member_a",
      body: {
        eventId: pushEventId,
        eventType: "points_adjusted",
        encryptedEnvelope: encryptedPush,
      },
    });
    expect(pushRes.status).toBe(200);

    // Also fetch read endpoints to verify zero leaks on reads
    expect((await sendJson("/api/household", { method: "GET", member: "member_a" })).status).toBe(
      200,
    );
    expect((await sendJson("/api/quests", { method: "GET", member: "member_a" })).status).toBe(200);
    expect((await sendJson("/api/shop", { method: "GET", member: "member_a" })).status).toBe(200);
    expect((await sendJson("/api/themes", { method: "GET", member: "member_b" })).status).toBe(200);
    expect((await sendJson("/api/activity", { method: "GET", member: "member_a" })).status).toBe(
      200,
    );
    expect(
      (
        await sendJson("/api/sync?includeArchived=true&includeCleared=true&includeInactive=true", {
          method: "GET",
          member: "member_a",
        })
      ).status,
    ).toBe(200);

    await new Promise((resolve) => setTimeout(resolve, 50));
    ws.close(1000, "done");

    // 8. Inspect EVERY table & row directly inside HouseholdDurableObject SQLite!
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

    // Verify SQLite actually persisted real rows across our tables
    expect(sqliteDump).toContain("household");
    expect(sqliteDump).toContain(questId);
    expect(sqliteDump).toContain(rewardId);
    expect(sqliteDump).toContain(redemptionId);
    expect(sqliteDump).toContain(customThemeId);
    expect(capturedWsFrames.length).toBeGreaterThanOrEqual(5);

    // 9. Assert ZERO plaintext canary leaks across ALL 4 surfaces!
    assertZeroCanaryLeak("HTTP request bodies", capturedHttpRequests.join("\n"));
    assertZeroCanaryLeak("HTTP response bodies", capturedHttpResponses.join("\n"));
    assertZeroCanaryLeak("WebSocket broadcast frames", capturedWsFrames.join("\n"));
    assertZeroCanaryLeak("Durable Object SQLite storage", sqliteDump);
  });
});
