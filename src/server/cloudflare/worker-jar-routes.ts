import {
  addJarMemberBodySchema,
  adjustPointsBodySchema,
  approveQuestBodySchema,
  archiveJarBodySchema,
  completeQuestBodySchema,
  createCustomThemeBodySchema,
  createHouseRuleBodySchema,
  createJarBodySchema,
  createQuestBodySchema,
  createRewardBodySchema,
  fulfillRedemptionBodySchema,
  redeemRewardBodySchema,
  refundRedemptionBodySchema,
  rejectQuestBodySchema,
  reverseAdjustmentBodySchema,
  setActivityReactionBodySchema,
  setPauseModeBodySchema,
  setPinnedRewardBodySchema,
  swapRolesBodySchema,
  updateCustomThemeBodySchema,
  updateHouseRuleBodySchema,
  updateProfileBodySchema,
  updateQuestBodySchema,
  updateRewardBodySchema,
} from "../../shared/contracts/wire-schemas";
import {
  actorMemberId,
  handlePushNotify,
  parseJsonBody,
  parseOptionalPositiveInt,
  parseSyncOptions,
  requireIdempotencyKey,
  respondDoResult,
  type WorkerHono,
} from "./worker-helpers";

export function registerJarRoutes(app: WorkerHono): void {
  app.get("/api/jars", async (c) =>
    respondDoResult(c, await c.get("householdDo").listJars(actorMemberId(c))),
  );

  app.post("/api/jars", async (c) => {
    const body = await parseJsonBody(c, createJarBodySchema, "Invalid jar creation payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").createJar({
        actorMemberId: actorMemberId(c),
        jarId: body.data.id ?? crypto.randomUUID(),
        ...(body.data.earnerMemberId !== undefined
          ? { earnerMemberId: body.data.earnerMemberId }
          : {}),
        ...(body.data.earnerEmail !== undefined ? { earnerEmail: body.data.earnerEmail } : {}),
        newEarnerMemberId: crypto.randomUUID(),
        ...(body.data.coOrganizerIds !== undefined
          ? { coOrganizerIds: body.data.coOrganizerIds }
          : {}),
        keyFingerprint: body.data.keyFingerprint,
        encryptedProfile: body.data.encryptedProfile,
        timezone: body.data.timezone,
      }),
      201,
    );
  });

  app.patch("/api/jars/:jarId/archive", async (c) => {
    const body = await parseJsonBody(c, archiveJarBodySchema, "Invalid jar archive payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").setJarArchived({
        actorMemberId: actorMemberId(c),
        jarId: c.req.param("jarId"),
        archived: body.data.archived,
      }),
    );
  });

  app.delete("/api/jars/:jarId", async (c) =>
    respondDoResult(
      c,
      await c.get("householdDo").deleteJar({
        actorMemberId: actorMemberId(c),
        jarId: c.req.param("jarId"),
      }),
    ),
  );

  app.post("/api/jars/:jarId/members", async (c) => {
    const body = await parseJsonBody(c, addJarMemberBodySchema, "Invalid jar member payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").addJarMember({
        actorMemberId: actorMemberId(c),
        jarId: c.req.param("jarId"),
        ...(body.data.memberId !== undefined ? { memberId: body.data.memberId } : {}),
        ...(body.data.email !== undefined ? { email: body.data.email } : {}),
        newMemberId: crypto.randomUUID(),
      }),
      201,
    );
  });

  app.delete("/api/jars/:jarId/members/:memberId", async (c) =>
    respondDoResult(
      c,
      await c.get("householdDo").removeJarMember({
        actorMemberId: actorMemberId(c),
        jarId: c.req.param("jarId"),
        targetMemberId: c.req.param("memberId"),
      }),
    ),
  );

  app.get("/api/jars/:jarId/sync", async (c) =>
    respondDoResult(
      c,
      await c
        .get("householdDo")
        .getJarSyncState(c.req.param("jarId"), actorMemberId(c), parseSyncOptions(c)),
    ),
  );

  app.patch("/api/jars/:jarId/profile", async (c) => {
    const body = await parseJsonBody(c, updateProfileBodySchema, "Invalid profile update payload.");
    if (!body.ok) {
      return body.response;
    }
    const payload =
      body.data.timezone !== undefined
        ? { encryptedProfile: body.data.encryptedProfile, timezone: body.data.timezone }
        : { encryptedProfile: body.data.encryptedProfile };
    return respondDoResult(
      c,
      await c.get("householdDo").updateJarProfile(c.req.param("jarId"), actorMemberId(c), payload),
    );
  });

  app.patch("/api/jars/:jarId/pause", async (c) => {
    const body = await parseJsonBody(c, setPauseModeBodySchema, "Invalid pause mode payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c
        .get("householdDo")
        .setJarPauseMode(c.req.param("jarId"), actorMemberId(c), body.data.paused),
    );
  });

  app.patch("/api/jars/:jarId/pinned-reward", async (c) => {
    const body = await parseJsonBody(
      c,
      setPinnedRewardBodySchema,
      "Invalid pinned reward payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c
        .get("householdDo")
        .setJarPinnedReward(c.req.param("jarId"), actorMemberId(c), body.data.rewardId),
    );
  });

  app.post("/api/jars/:jarId/swap-roles", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(c, swapRolesBodySchema, "Invalid role swap payload.");
    if (!body.ok) {
      return body.response;
    }
    const result = await c.get("householdDo").swapJarRoles({
      actorMemberId: actorMemberId(c),
      jarId: c.req.param("jarId"),
      ...body.data,
      idempotencyKey: idem.key,
    });
    return respondDoResult(c, result, 200, ({ household, jar, entries }) => ({
      household,
      jar,
      entries,
    }));
  });

  app.post("/api/jars/:jarId/points/adjust", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(
      c,
      adjustPointsBodySchema,
      "Invalid point adjustment payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .adjustJarPoints(c.req.param("jarId"), actorMemberId(c), {
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 201, ({ household, entry }) => ({ household, entry }));
  });

  app.get("/api/jars/:jarId/activity", async (c) => {
    const limit = parseOptionalPositiveInt(c.req.query("limit"));
    const beforeSeq = parseOptionalPositiveInt(c.req.query("beforeSeq"));
    return respondDoResult(
      c,
      await c
        .get("householdDo")
        .listJarActivity(c.req.param("jarId"), actorMemberId(c), limit, beforeSeq),
    );
  });

  app.post("/api/jars/:jarId/activity/:id/reverse", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(
      c,
      reverseAdjustmentBodySchema,
      "Invalid adjustment reversal payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .reverseJarPointAdjustment(c.req.param("jarId"), actorMemberId(c), {
        targetEntryId: c.req.param("id"),
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 201, ({ household, entry }) => ({ household, entry }));
  });

  app.put("/api/jars/:jarId/activity/:id/reaction", async (c) => {
    const body = await parseJsonBody(
      c,
      setActivityReactionBodySchema,
      "Invalid activity reaction payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").setJarActivityReaction(c.req.param("jarId"), actorMemberId(c), {
        entryId: c.req.param("id"),
        reaction: body.data.reaction,
      }),
    );
  });

  app.get("/api/jars/:jarId/quests", async (c) => {
    const includeArchived = c.req.query("includeArchived") === "true";
    return respondDoResult(
      c,
      await c
        .get("householdDo")
        .listJarQuests(c.req.param("jarId"), actorMemberId(c), includeArchived),
    );
  });

  app.post("/api/jars/:jarId/quests", async (c) => {
    const body = await parseJsonBody(c, createQuestBodySchema, "Invalid quest payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").createJarQuest(c.req.param("jarId"), actorMemberId(c), body.data),
      201,
    );
  });

  app.patch("/api/jars/:jarId/quests/:id", async (c) => {
    const body = await parseJsonBody(c, updateQuestBodySchema, "Invalid quest update payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").updateJarQuest(c.req.param("jarId"), actorMemberId(c), {
        id: c.req.param("id"),
        ...body.data,
      }),
    );
  });

  app.post("/api/jars/:jarId/quests/:id/archive", async (c) =>
    respondDoResult(
      c,
      await c
        .get("householdDo")
        .archiveJarQuest(c.req.param("jarId"), actorMemberId(c), c.req.param("id")),
    ),
  );

  app.post("/api/jars/:jarId/quests/:id/complete", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(
      c,
      completeQuestBodySchema,
      "Invalid quest completion payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .completeJarQuest(c.req.param("jarId"), actorMemberId(c), {
        questId: c.req.param("id"),
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 200, ({ household, quest, entry }) => ({
      household,
      quest,
      entry,
    }));
  });

  app.post("/api/jars/:jarId/quests/:id/approve", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(c, approveQuestBodySchema, "Invalid quest approval payload.");
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .approveJarQuest(c.req.param("jarId"), actorMemberId(c), {
        questId: c.req.param("id"),
        entryId: body.data.entryId,
        encryptedApprovalNote: body.data.encryptedApprovalNote ?? null,
        encryptedActivityMeta: body.data.encryptedActivityMeta,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 200, ({ household, quest, entry }) => ({
      household,
      quest,
      entry,
    }));
  });

  app.post("/api/jars/:jarId/quests/:id/reject", async (c) => {
    const body = await parseJsonBody(c, rejectQuestBodySchema, "Invalid quest rejection payload.");
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .rejectJarQuest(c.req.param("jarId"), actorMemberId(c), {
        questId: c.req.param("id"),
        ...body.data,
      });
    return respondDoResult(c, result, 200, ({ household, quest, entry }) => ({
      household,
      quest,
      entry,
    }));
  });

  app.get("/api/jars/:jarId/rules", async (c) =>
    respondDoResult(
      c,
      await c.get("householdDo").listJarHouseRules(c.req.param("jarId"), actorMemberId(c)),
    ),
  );

  app.post("/api/jars/:jarId/rules", async (c) => {
    const body = await parseJsonBody(c, createHouseRuleBodySchema, "Invalid house rule payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c
        .get("householdDo")
        .createJarHouseRule(c.req.param("jarId"), actorMemberId(c), body.data),
      201,
    );
  });

  app.patch("/api/jars/:jarId/rules/:id", async (c) => {
    const body = await parseJsonBody(
      c,
      updateHouseRuleBodySchema,
      "Invalid house rule update payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").updateJarHouseRule(c.req.param("jarId"), actorMemberId(c), {
        id: c.req.param("id"),
        ...body.data,
      }),
    );
  });

  app.delete("/api/jars/:jarId/rules/:id", async (c) =>
    respondDoResult(
      c,
      await c
        .get("householdDo")
        .deleteJarHouseRule(c.req.param("jarId"), actorMemberId(c), c.req.param("id")),
    ),
  );

  app.get("/api/jars/:jarId/shop", async (c) => {
    const includeInactive = c.req.query("includeInactive") === "true";
    return respondDoResult(
      c,
      await c
        .get("householdDo")
        .listJarShop(c.req.param("jarId"), actorMemberId(c), includeInactive),
    );
  });

  app.post("/api/jars/:jarId/rewards", async (c) => {
    const body = await parseJsonBody(c, createRewardBodySchema, "Invalid reward payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").createJarReward(c.req.param("jarId"), actorMemberId(c), body.data),
      201,
    );
  });

  app.patch("/api/jars/:jarId/rewards/:id", async (c) => {
    const body = await parseJsonBody(c, updateRewardBodySchema, "Invalid reward update payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").updateJarReward(c.req.param("jarId"), actorMemberId(c), {
        id: c.req.param("id"),
        ...body.data,
      }),
    );
  });

  app.post("/api/jars/:jarId/rewards/:id/redeem", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(c, redeemRewardBodySchema, "Invalid redemption payload.");
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .redeemJarReward(c.req.param("jarId"), actorMemberId(c), {
        rewardId: c.req.param("id"),
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 201, ({ household, reward, redemption, entry }) => ({
      household,
      reward,
      redemption,
      entry,
    }));
  });

  app.post("/api/jars/:jarId/redemptions/:id/fulfill", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(c, fulfillRedemptionBodySchema, "Invalid fulfill payload.");
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .fulfillJarRedemption(c.req.param("jarId"), actorMemberId(c), {
        redemptionId: c.req.param("id"),
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 200, ({ household, reward, redemption, entry }) => ({
      household,
      reward,
      redemption,
      entry,
    }));
  });

  app.post("/api/jars/:jarId/redemptions/:id/refund", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(c, refundRedemptionBodySchema, "Invalid refund payload.");
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .refundJarRedemption(c.req.param("jarId"), actorMemberId(c), {
        redemptionId: c.req.param("id"),
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 200, ({ household, reward, redemption, entry }) => ({
      household,
      reward,
      redemption,
      entry,
    }));
  });

  app.get("/api/jars/:jarId/themes", async (c) =>
    respondDoResult(
      c,
      await c.get("householdDo").listJarCustomThemes(c.req.param("jarId"), actorMemberId(c)),
    ),
  );

  app.post("/api/jars/:jarId/themes", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(
      c,
      createCustomThemeBodySchema,
      "Invalid custom theme payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .createJarCustomTheme(c.req.param("jarId"), actorMemberId(c), {
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 201, ({ theme, version }) => ({ theme, version }));
  });

  app.put("/api/jars/:jarId/themes/:id", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(
      c,
      updateCustomThemeBodySchema,
      "Invalid custom theme update payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .updateJarCustomTheme(c.req.param("jarId"), actorMemberId(c), {
        id: c.req.param("id"),
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 200, ({ theme, version }) => ({ theme, version }));
  });

  app.delete("/api/jars/:jarId/themes/:id", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const result = await c
      .get("householdDo")
      .deleteJarCustomTheme(c.req.param("jarId"), actorMemberId(c), {
        id: c.req.param("id"),
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 200, ({ deleted, version }) => ({ deleted, version }));
  });

  app.post("/api/jars/:jarId/push/notify", (c) => handlePushNotify(c, c.req.param("jarId")));
}
