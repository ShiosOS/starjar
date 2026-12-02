import { Hono, type Context } from "hono";
import * as v from "valibot";
import type { AuthenticatedMember } from "../../shared/domain/household/member-slot";
import { PRIMARY_JAR_ID } from "../../shared/domain/jars/jar";
import type { DomainErrorCode } from "../../shared/domain/shared/errors";
import { assertNever } from "../../shared/domain/shared/exhaustive";
import {
  addJarMemberBodySchema,
  adjustPointsBodySchema,
  approveQuestBodySchema,
  archiveJarBodySchema,
  completeQuestBodySchema,
  createCustomThemeBodySchema,
  createHouseRuleBodySchema,
  createJarBodySchema,
  createMakeupBodySchema,
  createQuestBodySchema,
  createRewardBodySchema,
  fulfillRedemptionBodySchema,
  initializeHouseholdBodySchema,
  inviteMemberBodySchema,
  notifyPushBodySchema,
  redeemRewardBodySchema,
  refundRedemptionBodySchema,
  registerPushSubscriptionBodySchema,
  rejectQuestBodySchema,
  reverseAdjustmentBodySchema,
  sendBackMakeupBodySchema,
  setActivityReactionBodySchema,
  setPauseModeBodySchema,
  setPinnedRewardBodySchema,
  signOffMakeupBodySchema,
  submitMakeupBodySchema,
  swapRolesBodySchema,
  unregisterPushSubscriptionBodySchema,
  updateCustomThemeBodySchema,
  updateHouseRuleBodySchema,
  updateMemberBodySchema,
  updateProfileBodySchema,
  updateQuestBodySchema,
  updateRewardBodySchema,
} from "../../shared/contracts/wire-schemas";
import {
  AccessJwtAuthenticator,
  type AccessAuthenticatorOptions,
  type AuthEnvConfig,
} from "./access-auth";
import { AUTHENTICATED_MEMBER_HEADER, HouseholdDurableObject, type DoResult } from "./household-do";
import { isVapidConfigured, type VapidEnvConfig } from "./vapid-push-adapter";

export { HouseholdDurableObject };

const HOUSEHOLD_INSTANCE_NAME = "household-primary";

export interface WorkerEnv extends AuthEnvConfig, VapidEnvConfig {
  readonly HOUSEHOLD_DO?: DurableObjectNamespace<HouseholdDurableObject>;
}

interface RouteVariables {
  member: AuthenticatedMember;
  householdDo: DurableObjectStub<HouseholdDurableObject>;
}

type WorkerHono = Hono<{ Bindings: WorkerEnv; Variables: RouteVariables }>;
type AppContext = Context<{ Bindings: WorkerEnv; Variables: RouteVariables }>;

function domainErrorStatus(code: DomainErrorCode): 400 | 403 | 404 | 409 {
  switch (code) {
    case "UNAUTHORIZED_ROLE":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "INVALID_STATE_TRANSITION":
    case "INSUFFICIENT_POINTS":
    case "OUT_OF_STOCK":
    case "COOLDOWN_ACTIVE":
      return 409;
    case "INVALID_INPUT":
    case "INVALID_MEMBER_EMAILS":
      return 400;
    default:
      return assertNever(code, "Unhandled domain error code");
  }
}

function parseOptionalPositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : undefined;
}

function parseSyncOptions(c: AppContext): {
  readonly includeArchivedQuests: boolean;
  readonly includeClearedMakeups: boolean;
  readonly includeInactiveRewards: boolean;
  readonly activityLimit?: number;
} {
  const includeArchivedQuests = c.req.query("includeArchived") === "true";
  const includeClearedMakeups = c.req.query("includeCleared") === "true";
  const includeInactiveRewards = c.req.query("includeInactive") === "true";
  const activityLimit = parseOptionalPositiveInt(c.req.query("activityLimit"));
  return activityLimit !== undefined
    ? { includeArchivedQuests, includeClearedMakeups, includeInactiveRewards, activityLimit }
    : { includeArchivedQuests, includeClearedMakeups, includeInactiveRewards };
}

function resolveHouseholdStub(env: WorkerEnv): DurableObjectStub<HouseholdDurableObject> | null {
  const binding = env.HOUSEHOLD_DO;
  if (binding === undefined) {
    return null;
  }
  return binding.get(binding.idFromName(HOUSEHOLD_INSTANCE_NAME));
}

function actorMemberId(c: AppContext): string {
  const member = c.get("member");
  return member.memberId ?? member.slot;
}

function routeParam(c: AppContext, name: string): string {
  return c.req.param(name) ?? "";
}

async function parseJsonBody<T>(
  c: AppContext,
  schema: v.GenericSchema<unknown, T>,
  invalidMessage: string,
): Promise<
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly response: Response }
> {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch (_error) {
    return {
      ok: false,
      response: c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400),
    };
  }
  const parsed = v.safeParse(schema, rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      response: c.json({ error: "INVALID_INPUT", message: invalidMessage }, 400),
    };
  }
  return { ok: true, data: parsed.output };
}

function requireIdempotencyKey(
  c: AppContext,
):
  | { readonly ok: true; readonly key: string }
  | { readonly ok: false; readonly response: Response } {
  const key = c.req.header("Idempotency-Key")?.trim();
  if (key === undefined || key.length === 0) {
    return {
      ok: false,
      response: c.json(
        { error: "INVALID_INPUT", message: "Idempotency-Key header required." },
        400,
      ),
    };
  }
  return { ok: true, key };
}

function respondDoResult<T>(
  c: AppContext,
  result: DoResult<T>,
  successStatus: 200 | 201 = 200,
  mapData?: (data: T) => unknown,
): Response {
  if (!result.ok) {
    return c.json({ error: result.code, message: result.message }, domainErrorStatus(result.code));
  }
  return c.json(mapData !== undefined ? mapData(result.data) : result.data, successStatus);
}

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' ws: wss:",
  "manifest-src 'self'",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
};

function registerMemberRoutes(app: WorkerHono): void {
  app.get("/api/members", async (c) =>
    respondDoResult(c, await c.get("householdDo").listMembers(actorMemberId(c))),
  );

  app.post("/api/members", async (c) => {
    const body = await parseJsonBody(c, inviteMemberBodySchema, "Invalid member invite payload.");
    if (!body.ok) {
      return body.response;
    }
    const command =
      body.data.canCreateJars !== undefined
        ? {
            actorMemberId: actorMemberId(c),
            newMemberId: crypto.randomUUID(),
            email: body.data.email,
            canCreateJars: body.data.canCreateJars,
          }
        : {
            actorMemberId: actorMemberId(c),
            newMemberId: crypto.randomUUID(),
            email: body.data.email,
          };
    return respondDoResult(c, await c.get("householdDo").inviteMember(command), 201);
  });

  app.patch("/api/members/:memberId", async (c) => {
    const body = await parseJsonBody(c, updateMemberBodySchema, "Invalid member update payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").updateMember({
        actorMemberId: actorMemberId(c),
        targetMemberId: c.req.param("memberId"),
        canCreateJars: body.data.canCreateJars,
      }),
    );
  });

  app.delete("/api/members/:memberId", async (c) =>
    respondDoResult(
      c,
      await c.get("householdDo").revokeMember({
        actorMemberId: actorMemberId(c),
        targetMemberId: c.req.param("memberId"),
      }),
    ),
  );
}

function registerMultiJarRoutes(app: WorkerHono): void {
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

  const handleUpdateJarProfile = async (c: AppContext): Promise<Response> => {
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
      await c
        .get("householdDo")
        .updateJarProfile(routeParam(c, "jarId"), actorMemberId(c), payload),
    );
  };
  app.put("/api/jars/:jarId/profile", handleUpdateJarProfile);
  app.patch("/api/jars/:jarId/profile", handleUpdateJarProfile);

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

  const handleUpdateJarQuest = async (c: AppContext): Promise<Response> => {
    const body = await parseJsonBody(c, updateQuestBodySchema, "Invalid quest update payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").updateJarQuest(routeParam(c, "jarId"), actorMemberId(c), {
        id: routeParam(c, "id"),
        ...body.data,
      }),
    );
  };
  app.put("/api/jars/:jarId/quests/:id", handleUpdateJarQuest);
  app.patch("/api/jars/:jarId/quests/:id", handleUpdateJarQuest);

  const handleArchiveJarQuest = async (c: AppContext): Promise<Response> =>
    respondDoResult(
      c,
      await c
        .get("householdDo")
        .archiveJarQuest(routeParam(c, "jarId"), actorMemberId(c), routeParam(c, "id")),
    );
  app.post("/api/jars/:jarId/quests/:id/archive", handleArchiveJarQuest);
  app.delete("/api/jars/:jarId/quests/:id", handleArchiveJarQuest);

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

  const handleUpdateJarRule = async (c: AppContext): Promise<Response> => {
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
      await c.get("householdDo").updateJarHouseRule(routeParam(c, "jarId"), actorMemberId(c), {
        id: routeParam(c, "id"),
        ...body.data,
      }),
    );
  };
  app.put("/api/jars/:jarId/rules/:id", handleUpdateJarRule);
  app.patch("/api/jars/:jarId/rules/:id", handleUpdateJarRule);

  app.delete("/api/jars/:jarId/rules/:id", async (c) =>
    respondDoResult(
      c,
      await c
        .get("householdDo")
        .deleteJarHouseRule(c.req.param("jarId"), actorMemberId(c), c.req.param("id")),
    ),
  );

  app.get("/api/jars/:jarId/makeups", async (c) => {
    const includeCleared = c.req.query("includeCleared") === "true";
    return respondDoResult(
      c,
      await c
        .get("householdDo")
        .listJarMakeups(c.req.param("jarId"), actorMemberId(c), includeCleared),
    );
  });

  app.post("/api/jars/:jarId/makeups", async (c) => {
    const body = await parseJsonBody(c, createMakeupBodySchema, "Invalid make-up payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").createJarMakeup(c.req.param("jarId"), actorMemberId(c), body.data),
      201,
    );
  });

  app.post("/api/jars/:jarId/makeups/:id/submit", async (c) => {
    const body = await parseJsonBody(
      c,
      submitMakeupBodySchema,
      "Invalid make-up submission payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .submitJarMakeupDone(c.req.param("jarId"), actorMemberId(c), {
        makeupId: c.req.param("id"),
        ...body.data,
      });
    return respondDoResult(c, result, 200, ({ household, makeup, entry }) => ({
      household,
      makeup,
      entry,
    }));
  });

  app.post("/api/jars/:jarId/makeups/:id/sign-off", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(
      c,
      signOffMakeupBodySchema,
      "Invalid make-up sign-off payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .signOffJarMakeup(c.req.param("jarId"), actorMemberId(c), {
        makeupId: c.req.param("id"),
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 200, ({ household, makeup, entry }) => ({
      household,
      makeup,
      entry,
    }));
  });

  app.post("/api/jars/:jarId/makeups/:id/send-back", async (c) => {
    const body = await parseJsonBody(
      c,
      sendBackMakeupBodySchema,
      "Invalid make-up feedback payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .sendBackJarMakeup(c.req.param("jarId"), actorMemberId(c), {
        makeupId: c.req.param("id"),
        ...body.data,
      });
    return respondDoResult(c, result, 200, ({ household, makeup, entry }) => ({
      household,
      makeup,
      entry,
    }));
  });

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

  const handleUpdateJarReward = async (c: AppContext): Promise<Response> => {
    const body = await parseJsonBody(c, updateRewardBodySchema, "Invalid reward update payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").updateJarReward(routeParam(c, "jarId"), actorMemberId(c), {
        id: routeParam(c, "id"),
        ...body.data,
      }),
    );
  };
  app.put("/api/jars/:jarId/rewards/:id", handleUpdateJarReward);
  app.patch("/api/jars/:jarId/rewards/:id", handleUpdateJarReward);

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

async function handlePushNotify(c: AppContext, jarId: string): Promise<Response> {
  const body = await parseJsonBody(c, notifyPushBodySchema, "Invalid push notify payload.");
  if (!body.ok) {
    return body.response;
  }
  return respondDoResult(
    c,
    await c.get("householdDo").dispatchJarEncryptedPush(
      {
        jarId,
        actorMemberId: actorMemberId(c),
        ...body.data,
      },
      {
        VAPID_PUBLIC_KEY: c.env.VAPID_PUBLIC_KEY,
        VAPID_PRIVATE_KEY: c.env.VAPID_PRIVATE_KEY,
        VAPID_SUBJECT: c.env.VAPID_SUBJECT,
      },
    ),
  );
}

function registerLegacyRoutes(app: WorkerHono): void {
  app.get("/api/ws", (c) => {
    const headers = new Headers(c.req.raw.headers);
    headers.set(AUTHENTICATED_MEMBER_HEADER, actorMemberId(c));
    return c
      .get("householdDo")
      .fetch(new Request(c.req.raw.url, { method: c.req.raw.method, headers }));
  });

  app.get("/api/sync", async (c) =>
    respondDoResult(
      c,
      await c.get("householdDo").getSyncState(parseSyncOptions(c), actorMemberId(c)),
    ),
  );

  app.get("/api/household", async (c) =>
    respondDoResult(c, await c.get("householdDo").getHousehold(actorMemberId(c))),
  );

  app.post("/api/household/init", async (c) => {
    const body = await parseJsonBody(
      c,
      initializeHouseholdBodySchema,
      "Invalid household payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").initializeHousehold(body.data, actorMemberId(c)),
      201,
    );
  });

  app.patch("/api/household/profile", async (c) => {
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
      await c.get("householdDo").updateJarProfile(PRIMARY_JAR_ID, actorMemberId(c), payload),
    );
  });

  app.patch("/api/household/pause", async (c) => {
    const body = await parseJsonBody(c, setPauseModeBodySchema, "Invalid pause mode payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c
        .get("householdDo")
        .setJarPauseMode(PRIMARY_JAR_ID, actorMemberId(c), body.data.paused),
    );
  });

  app.patch("/api/household/pinned-reward", async (c) => {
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
        .setJarPinnedReward(PRIMARY_JAR_ID, actorMemberId(c), body.data.rewardId),
    );
  });

  app.post("/api/household/swap-roles", async (c) => {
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
      jarId: PRIMARY_JAR_ID,
      ...body.data,
      idempotencyKey: idem.key,
    });
    return respondDoResult(c, result, 200, ({ household, entries }) => ({ household, entries }));
  });

  app.post("/api/points/adjust", async (c) => {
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
    const result = await c.get("householdDo").adjustJarPoints(PRIMARY_JAR_ID, actorMemberId(c), {
      ...body.data,
      idempotencyKey: idem.key,
    });
    return respondDoResult(c, result, 201, ({ household, entry }) => ({ household, entry }));
  });

  app.get("/api/activity", async (c) => {
    const limit = parseOptionalPositiveInt(c.req.query("limit"));
    const beforeSeq = parseOptionalPositiveInt(c.req.query("beforeSeq"));
    return respondDoResult(
      c,
      await c
        .get("householdDo")
        .listJarActivity(PRIMARY_JAR_ID, actorMemberId(c), limit, beforeSeq),
    );
  });

  app.post("/api/activity/:id/reverse", async (c) => {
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
      .reverseJarPointAdjustment(PRIMARY_JAR_ID, actorMemberId(c), {
        targetEntryId: c.req.param("id"),
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 201, ({ household, entry }) => ({ household, entry }));
  });

  app.put("/api/activity/:id/reaction", async (c) => {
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
      await c.get("householdDo").setJarActivityReaction(PRIMARY_JAR_ID, actorMemberId(c), {
        entryId: c.req.param("id"),
        reaction: body.data.reaction,
      }),
    );
  });

  app.get("/api/quests", async (c) => {
    const includeArchived = c.req.query("includeArchived") === "true";
    return respondDoResult(
      c,
      await c.get("householdDo").listJarQuests(PRIMARY_JAR_ID, actorMemberId(c), includeArchived),
    );
  });

  app.post("/api/quests", async (c) => {
    const body = await parseJsonBody(c, createQuestBodySchema, "Invalid quest payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").createJarQuest(PRIMARY_JAR_ID, actorMemberId(c), body.data),
      201,
    );
  });

  app.patch("/api/quests/:id", async (c) => {
    const body = await parseJsonBody(c, updateQuestBodySchema, "Invalid quest update payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").updateJarQuest(PRIMARY_JAR_ID, actorMemberId(c), {
        id: c.req.param("id"),
        ...body.data,
      }),
    );
  });

  app.post("/api/quests/:id/archive", async (c) =>
    respondDoResult(
      c,
      await c
        .get("householdDo")
        .archiveJarQuest(PRIMARY_JAR_ID, actorMemberId(c), c.req.param("id")),
    ),
  );

  app.post("/api/quests/:id/complete", async (c) => {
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
    const result = await c.get("householdDo").completeJarQuest(PRIMARY_JAR_ID, actorMemberId(c), {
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

  app.post("/api/quests/:id/approve", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(c, approveQuestBodySchema, "Invalid quest approval payload.");
    if (!body.ok) {
      return body.response;
    }
    const result = await c.get("householdDo").approveJarQuest(PRIMARY_JAR_ID, actorMemberId(c), {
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

  app.post("/api/quests/:id/reject", async (c) => {
    const body = await parseJsonBody(c, rejectQuestBodySchema, "Invalid quest rejection payload.");
    if (!body.ok) {
      return body.response;
    }
    const result = await c.get("householdDo").rejectJarQuest(PRIMARY_JAR_ID, actorMemberId(c), {
      questId: c.req.param("id"),
      ...body.data,
    });
    return respondDoResult(c, result, 200, ({ household, quest, entry }) => ({
      household,
      quest,
      entry,
    }));
  });

  app.get("/api/rules", async (c) =>
    respondDoResult(
      c,
      await c.get("householdDo").listJarHouseRules(PRIMARY_JAR_ID, actorMemberId(c)),
    ),
  );

  app.post("/api/rules", async (c) => {
    const body = await parseJsonBody(c, createHouseRuleBodySchema, "Invalid house rule payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").createJarHouseRule(PRIMARY_JAR_ID, actorMemberId(c), body.data),
      201,
    );
  });

  app.patch("/api/rules/:id", async (c) => {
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
      await c.get("householdDo").updateJarHouseRule(PRIMARY_JAR_ID, actorMemberId(c), {
        id: c.req.param("id"),
        ...body.data,
      }),
    );
  });

  app.delete("/api/rules/:id", async (c) =>
    respondDoResult(
      c,
      await c
        .get("householdDo")
        .deleteJarHouseRule(PRIMARY_JAR_ID, actorMemberId(c), c.req.param("id")),
    ),
  );

  app.get("/api/makeups", async (c) => {
    const includeCleared = c.req.query("includeCleared") === "true";
    return respondDoResult(
      c,
      await c.get("householdDo").listJarMakeups(PRIMARY_JAR_ID, actorMemberId(c), includeCleared),
    );
  });

  app.post("/api/makeups", async (c) => {
    const body = await parseJsonBody(c, createMakeupBodySchema, "Invalid make-up payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").createJarMakeup(PRIMARY_JAR_ID, actorMemberId(c), body.data),
      201,
    );
  });

  app.post("/api/makeups/:id/submit", async (c) => {
    const body = await parseJsonBody(
      c,
      submitMakeupBodySchema,
      "Invalid make-up submission payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c
      .get("householdDo")
      .submitJarMakeupDone(PRIMARY_JAR_ID, actorMemberId(c), {
        makeupId: c.req.param("id"),
        ...body.data,
      });
    return respondDoResult(c, result, 200, ({ household, makeup, entry }) => ({
      household,
      makeup,
      entry,
    }));
  });

  app.post("/api/makeups/:id/sign-off", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(
      c,
      signOffMakeupBodySchema,
      "Invalid make-up sign-off payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c.get("householdDo").signOffJarMakeup(PRIMARY_JAR_ID, actorMemberId(c), {
      makeupId: c.req.param("id"),
      ...body.data,
      idempotencyKey: idem.key,
    });
    return respondDoResult(c, result, 200, ({ household, makeup, entry }) => ({
      household,
      makeup,
      entry,
    }));
  });

  app.post("/api/makeups/:id/send-back", async (c) => {
    const body = await parseJsonBody(
      c,
      sendBackMakeupBodySchema,
      "Invalid make-up feedback payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    const result = await c.get("householdDo").sendBackJarMakeup(PRIMARY_JAR_ID, actorMemberId(c), {
      makeupId: c.req.param("id"),
      ...body.data,
    });
    return respondDoResult(c, result, 200, ({ household, makeup, entry }) => ({
      household,
      makeup,
      entry,
    }));
  });

  app.get("/api/shop", async (c) => {
    const includeInactive = c.req.query("includeInactive") === "true";
    return respondDoResult(
      c,
      await c.get("householdDo").listJarShop(PRIMARY_JAR_ID, actorMemberId(c), includeInactive),
    );
  });

  app.post("/api/rewards", async (c) => {
    const body = await parseJsonBody(c, createRewardBodySchema, "Invalid reward payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").createJarReward(PRIMARY_JAR_ID, actorMemberId(c), body.data),
      201,
    );
  });

  app.patch("/api/rewards/:id", async (c) => {
    const body = await parseJsonBody(c, updateRewardBodySchema, "Invalid reward update payload.");
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").updateJarReward(PRIMARY_JAR_ID, actorMemberId(c), {
        id: c.req.param("id"),
        ...body.data,
      }),
    );
  });

  app.post("/api/rewards/:id/redeem", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const body = await parseJsonBody(c, redeemRewardBodySchema, "Invalid redemption payload.");
    if (!body.ok) {
      return body.response;
    }
    const result = await c.get("householdDo").redeemJarReward(PRIMARY_JAR_ID, actorMemberId(c), {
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

  app.post("/api/redemptions/:id/fulfill", async (c) => {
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
      .fulfillJarRedemption(PRIMARY_JAR_ID, actorMemberId(c), {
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

  app.post("/api/redemptions/:id/refund", async (c) => {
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
      .refundJarRedemption(PRIMARY_JAR_ID, actorMemberId(c), {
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

  app.get("/api/themes", async (c) =>
    respondDoResult(
      c,
      await c.get("householdDo").listJarCustomThemes(PRIMARY_JAR_ID, actorMemberId(c)),
    ),
  );

  app.post("/api/themes", async (c) => {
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
      .createJarCustomTheme(PRIMARY_JAR_ID, actorMemberId(c), {
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 201, ({ theme, version }) => ({ theme, version }));
  });

  app.put("/api/themes/:id", async (c) => {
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
      .updateJarCustomTheme(PRIMARY_JAR_ID, actorMemberId(c), {
        id: c.req.param("id"),
        ...body.data,
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 200, ({ theme, version }) => ({ theme, version }));
  });

  app.delete("/api/themes/:id", async (c) => {
    const idem = requireIdempotencyKey(c);
    if (!idem.ok) {
      return idem.response;
    }
    const result = await c
      .get("householdDo")
      .deleteJarCustomTheme(PRIMARY_JAR_ID, actorMemberId(c), {
        id: c.req.param("id"),
        idempotencyKey: idem.key,
      });
    return respondDoResult(c, result, 200, ({ deleted, version }) => ({ deleted, version }));
  });

  app.get("/api/push/subscriptions", async (c) =>
    respondDoResult(c, await c.get("householdDo").listPushSubscriptions(actorMemberId(c))),
  );

  app.post("/api/push/subscriptions", async (c) => {
    const body = await parseJsonBody(
      c,
      registerPushSubscriptionBodySchema,
      "Invalid push subscription payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").registerPushSubscription({
        actor: c.get("member").slot,
        memberId: actorMemberId(c),
        id: crypto.randomUUID(),
        endpoint: body.data.endpoint,
        p256dh: body.data.p256dh,
        auth: body.data.auth,
        enabledEvents: body.data.enabledEvents,
        mutedJarIds: body.data.mutedJarIds,
        quietStartMinutes: body.data.quietStartMinutes ?? null,
        quietEndMinutes: body.data.quietEndMinutes ?? null,
        timezone: body.data.timezone ?? null,
      }),
    );
  });

  app.delete("/api/push/subscriptions", async (c) => {
    const body = await parseJsonBody(
      c,
      unregisterPushSubscriptionBodySchema,
      "Invalid push unsubscribe payload.",
    );
    if (!body.ok) {
      return body.response;
    }
    return respondDoResult(
      c,
      await c.get("householdDo").unregisterPushSubscription(actorMemberId(c), body.data.endpoint),
    );
  });

  app.post("/api/push/notify", (c) => handlePushNotify(c, PRIMARY_JAR_ID));
}

function buildWorkerApp(authOptions: AccessAuthenticatorOptions = {}): WorkerHono {
  const authenticator = new AccessJwtAuthenticator(authOptions);
  const app: WorkerHono = new Hono<{ Bindings: WorkerEnv; Variables: RouteVariables }>();

  app.use("*", async (c, next) => {
    await next();
    if (c.res.status === 101) {
      return;
    }
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      c.res.headers.set(name, value);
    }
  });

  app.get("/api/health", async (c) => {
    const stub = resolveHouseholdStub(c.env);
    if (stub === null) {
      return c.text("Not Found", 404);
    }
    const status = await stub.checkHealth();
    return c.json(status, 200);
  });

  app.use("/api/*", async (c, next) => {
    const identity = await authenticator.resolveIdentity(c.req.raw, c.env);
    if (identity === null) {
      return c.text("Not Found", 404);
    }

    const stub = resolveHouseholdStub(c.env);
    const member =
      stub !== null
        ? await stub.resolveAuthenticatedMember(identity, {
            adminEmail: c.env.ADMIN_EMAIL,
            memberAEmail: c.env.MEMBER_A_EMAIL,
            memberBEmail: c.env.MEMBER_B_EMAIL,
            devMode: c.env.DEV_AUTH_BYPASS === "true",
          })
        : authenticator.resolveEnvFallbackMember(identity, c.env);

    if (member === null) {
      return c.text("Not Found", 404);
    }
    c.set("member", member);
    await next();
    return;
  });

  app.get("/api/me", (c) => c.json(c.get("member"), 200));

  app.get("/api/push/config", (c) => {
    const publicKey = c.env.VAPID_PUBLIC_KEY?.trim() ?? "";
    return c.json(
      {
        vapidPublicKey: publicKey.length > 0 ? publicKey : null,
        configured: isVapidConfigured(c.env),
      },
      200,
    );
  });

  app.use("/api/*", async (c, next) => {
    const stub = resolveHouseholdStub(c.env);
    if (stub === null) {
      return c.text("Not Found", 404);
    }
    c.set("householdDo", stub);
    await next();
    return;
  });

  registerMemberRoutes(app);
  registerMultiJarRoutes(app);
  registerLegacyRoutes(app);

  return app;
}

export type WorkerAppType = ReturnType<typeof buildWorkerApp>;

export function createWorkerApp(authOptions: AccessAuthenticatorOptions = {}): WorkerAppType {
  return buildWorkerApp(authOptions);
}

export default createWorkerApp();
