import { Hono } from "hono";
import * as v from "valibot";
import type {
  ActivityPageDto,
  AdjustPointsCommand,
  AdjustPointsResult,
} from "../../application/activity/use-cases";
import type {
  HouseholdStateDto,
  InitializeHouseholdCommand,
  SwapRolesCommand,
  SwapRolesResult,
  UpdateHouseholdProfileCommand,
} from "../../application/household/use-cases";
import type {
  DispatchEncryptedPushCommand,
  PushDispatchResult,
  PushSubscriptionListDto,
  RegisterPushSubscriptionCommand,
} from "../../application/notifications/use-cases";
import type {
  ApproveQuestCommand,
  ArchiveQuestCommand,
  CompleteQuestCommand,
  CreateQuestCommand,
  QuestActionResult,
  QuestListDto,
  QuestMutationDto,
  RejectQuestCommand,
  UpdateQuestCommand,
} from "../../application/quests/use-cases";
import type {
  CreateRewardCommand,
  FulfillRedemptionCommand,
  RedeemRewardCommand,
  RedemptionActionResult,
  RefundRedemptionCommand,
  RewardMutationDto,
  ShopDto,
  UpdateRewardCommand,
} from "../../application/rewards/use-cases";
import type { AuthenticatedPartner, PartnerSlot } from "../../domain/household/partner-slot";
import type {
  NotificationEventType,
  PushSubscriptionRecord,
} from "../../domain/notifications/notification-event";
import type { RecurrenceSchedule, WeekdayNumber } from "../../domain/quests/recurrence";
import type { DomainErrorCode } from "../../domain/shared/errors";
import { assertNever } from "../../domain/shared/exhaustive";
import type { HealthStatus } from "../../domain/shared/health";
import {
  AccessJwtAuthenticator,
  type AccessAuthenticatorOptions,
  type AuthEnvConfig,
} from "./access-auth";
import { isVapidConfigured, type VapidEnvConfig } from "./vapid-push-adapter";

export type DoResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: DomainErrorCode; readonly message: string };

export interface HouseholdDoGateway {
  checkHealth(): Promise<HealthStatus>;
  getHousehold(): Promise<DoResult<HouseholdStateDto>>;
  initializeHousehold(command: InitializeHouseholdCommand): Promise<DoResult<HouseholdStateDto>>;
  updateHouseholdProfile(
    command: UpdateHouseholdProfileCommand,
  ): Promise<DoResult<HouseholdStateDto>>;
  swapRoles(command: SwapRolesCommand): Promise<DoResult<SwapRolesResult>>;
  adjustPoints(command: AdjustPointsCommand): Promise<DoResult<AdjustPointsResult>>;
  listActivity(limit?: number, beforeSeq?: number): Promise<DoResult<ActivityPageDto>>;
  listQuests(includeArchived?: boolean): Promise<DoResult<QuestListDto>>;
  createQuest(command: CreateQuestCommand): Promise<DoResult<QuestMutationDto>>;
  updateQuest(command: UpdateQuestCommand): Promise<DoResult<QuestMutationDto>>;
  archiveQuest(command: ArchiveQuestCommand): Promise<DoResult<QuestMutationDto>>;
  completeQuest(command: CompleteQuestCommand): Promise<DoResult<QuestActionResult>>;
  approveQuest(command: ApproveQuestCommand): Promise<DoResult<QuestActionResult>>;
  rejectQuest(command: RejectQuestCommand): Promise<DoResult<QuestActionResult>>;
  listShop(includeInactive?: boolean): Promise<DoResult<ShopDto>>;
  createReward(command: CreateRewardCommand): Promise<DoResult<RewardMutationDto>>;
  updateReward(command: UpdateRewardCommand): Promise<DoResult<RewardMutationDto>>;
  redeemReward(command: RedeemRewardCommand): Promise<DoResult<RedemptionActionResult>>;
  fulfillRedemption(command: FulfillRedemptionCommand): Promise<DoResult<RedemptionActionResult>>;
  refundRedemption(command: RefundRedemptionCommand): Promise<DoResult<RedemptionActionResult>>;
  listPushSubscriptions(actor: PartnerSlot): Promise<DoResult<PushSubscriptionListDto>>;
  registerPushSubscription(
    command: RegisterPushSubscriptionCommand,
  ): Promise<DoResult<PushSubscriptionRecord>>;
  unregisterPushSubscription(
    actor: PartnerSlot,
    endpoint: string,
  ): Promise<DoResult<{ readonly deleted: boolean }>>;
  dispatchEncryptedPush(
    command: DispatchEncryptedPushCommand,
    vapid: VapidEnvConfig,
  ): Promise<DoResult<PushDispatchResult>>;
  connectWebSocket(request: Request): Promise<Response>;
}

export interface WorkerRouteBindings extends AuthEnvConfig, VapidEnvConfig {
  readonly HOUSEHOLD_DO?: unknown;
}

interface RouteVariables {
  partner: AuthenticatedPartner;
}

const cipherEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  ct: v.pipe(v.string(), v.minLength(1), v.maxLength(16_384)),
});

const weekdayNumberSchema = v.picklist<readonly WeekdayNumber[]>([0, 1, 2, 3, 4, 5, 6]);

const recurrenceScheduleSchema: v.GenericSchema<RecurrenceSchedule> = v.variant("type", [
  v.object({ type: v.literal("none") }),
  v.object({ type: v.literal("daily") }),
  v.object({
    type: v.literal("weekdays"),
    days: v.pipe(v.array(weekdayNumberSchema), v.minLength(1), v.maxLength(7)),
  }),
  v.object({ type: v.literal("weekly"), dayOfWeek: weekdayNumberSchema }),
  v.object({
    type: v.literal("interval"),
    everyDays: v.pipe(v.number(), v.integer(), v.minValue(2), v.maxValue(365)),
    anchorDate: v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/)),
  }),
]);

const initializeHouseholdSchema = v.object({
  assignerSlot: v.picklist(["partner_a", "partner_b"]),
  keyFingerprint: v.pipe(v.string(), v.regex(/^[0-9a-f]{32}$/)),
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
});

const updateProfileSchema = v.object({
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(64))),
});

const swapRolesSchema = v.object({
  balanceMode: v.picklist(["keep", "reset"]),
  resetEntryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  swapEntryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
});

const adjustPointsSchema = v.object({
  kind: v.picklist(["bonus", "deduction"]),
  amount: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedMeta: v.nullable(cipherEnvelopeSchema),
});

const createQuestSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedPayload: cipherEnvelopeSchema,
  points: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  requiresApproval: v.boolean(),
  recurrence: recurrenceScheduleSchema,
});

const updateQuestSchema = v.object({
  encryptedPayload: cipherEnvelopeSchema,
  points: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  requiresApproval: v.boolean(),
  recurrence: recurrenceScheduleSchema,
});

const completeQuestSchema = v.object({
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  submissionId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedNote: v.nullable(cipherEnvelopeSchema),
  encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
});

const approveQuestSchema = v.object({
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
});

const rejectQuestSchema = v.object({
  encryptedRejectionNote: v.nullable(cipherEnvelopeSchema),
});

const createRewardSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedPayload: cipherEnvelopeSchema,
  cost: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  stockRemaining: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000))),
  cooldownHours: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(720))),
});

const updateRewardSchema = v.object({
  encryptedPayload: cipherEnvelopeSchema,
  cost: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  stockRemaining: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000))),
  cooldownHours: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(720))),
  active: v.boolean(),
});

const redeemRewardSchema = v.object({
  redemptionId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedSnapshot: cipherEnvelopeSchema,
  encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
});

const fulfillRedemptionSchema = v.object({
  encryptedResolvedNote: v.nullable(cipherEnvelopeSchema),
});

const refundRedemptionSchema = v.object({
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedResolvedNote: v.nullable(cipherEnvelopeSchema),
  encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
});

const notificationEventSchema = v.picklist<readonly NotificationEventType[]>([
  "quest_submitted",
  "quest_approved",
  "quest_rejected",
  "points_adjusted",
  "reward_redeemed",
  "reward_fulfilled",
  "role_swapped",
  "test_push",
]);

const registerPushSubscriptionSchema = v.object({
  endpoint: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
  p256dh: v.pipe(v.string(), v.minLength(1), v.maxLength(512)),
  auth: v.pipe(v.string(), v.minLength(1), v.maxLength(256)),
  enabledEvents: v.array(notificationEventSchema),
});

const unregisterPushSubscriptionSchema = v.object({
  endpoint: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
});

const notifyPushSchema = v.object({
  eventId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  eventType: notificationEventSchema,
  encryptedEnvelope: cipherEnvelopeSchema,
});

function domainErrorStatus(code: DomainErrorCode): 400 | 403 | 409 {
  switch (code) {
    case "UNAUTHORIZED_ROLE":
      return 403;
    case "INVALID_STATE_TRANSITION":
    case "INSUFFICIENT_POINTS":
    case "OUT_OF_STOCK":
    case "COOLDOWN_ACTIVE":
      return 409;
    case "INVALID_INPUT":
    case "INVALID_PARTNER_EMAILS":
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

function buildWorkerRoutes(
  resolveGateway: (env: WorkerRouteBindings) => HouseholdDoGateway | null,
  authOptions: AccessAuthenticatorOptions = {},
) {
  const authenticator = new AccessJwtAuthenticator(authOptions);

  return new Hono<{ Bindings: WorkerRouteBindings; Variables: RouteVariables }>()
    .get("/api/health", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const status = await gateway.checkHealth();
      return c.json(status, 200);
    })
    .use("/api/*", async (c, next) => {
      const partner = await authenticator.authenticate(c.req.raw, c.env);
      if (partner === null) {
        return c.text("Not Found", 404);
      }
      c.set("partner", partner);
      await next();
      return;
    })
    .get("/api/me", (c) => c.json(c.get("partner"), 200))
    .get("/api/ws", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      return gateway.connectWebSocket(c.req.raw);
    })
    .get("/api/household", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const result = await gateway.getHousehold();
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .post("/api/household/init", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(initializeHouseholdSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid household payload." }, 400);
      }
      const result = await gateway.initializeHousehold(parsed.output);
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 201);
    })
    .patch("/api/household/profile", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(updateProfileSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid profile update payload." }, 400);
      }
      const partner = c.get("partner");
      const command =
        parsed.output.timezone !== undefined
          ? {
              actor: partner.slot,
              encryptedProfile: parsed.output.encryptedProfile,
              timezone: parsed.output.timezone,
            }
          : {
              actor: partner.slot,
              encryptedProfile: parsed.output.encryptedProfile,
            };
      const result = await gateway.updateHouseholdProfile(command);
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .post("/api/household/swap-roles", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
      if (idempotencyKey === undefined || idempotencyKey.length === 0) {
        return c.json({ error: "INVALID_INPUT", message: "Idempotency-Key header required." }, 400);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(swapRolesSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid role swap payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.swapRoles({
        actor: partner.slot,
        balanceMode: parsed.output.balanceMode,
        resetEntryId: parsed.output.resetEntryId,
        swapEntryId: parsed.output.swapEntryId,
        idempotencyKey,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json({ household: result.data.household, entries: result.data.entries }, 200);
    })
    .post("/api/points/adjust", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
      if (idempotencyKey === undefined || idempotencyKey.length === 0) {
        return c.json({ error: "INVALID_INPUT", message: "Idempotency-Key header required." }, 400);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(adjustPointsSchema, rawBody);
      if (!parsed.success) {
        return c.json(
          { error: "INVALID_INPUT", message: "Invalid point adjustment payload." },
          400,
        );
      }
      const partner = c.get("partner");
      const result = await gateway.adjustPoints({
        actor: partner.slot,
        kind: parsed.output.kind,
        amount: parsed.output.amount,
        entryId: parsed.output.entryId,
        encryptedMeta: parsed.output.encryptedMeta,
        idempotencyKey,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json({ household: result.data.household, entry: result.data.entry }, 201);
    })
    .get("/api/activity", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const limit = parseOptionalPositiveInt(c.req.query("limit"));
      const beforeSeq = parseOptionalPositiveInt(c.req.query("beforeSeq"));
      const result = await gateway.listActivity(limit, beforeSeq);
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .get("/api/quests", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const includeArchived = c.req.query("includeArchived") === "true";
      const result = await gateway.listQuests(includeArchived);
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .post("/api/quests", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(createQuestSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid quest payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.createQuest({
        actor: partner.slot,
        id: parsed.output.id,
        encryptedPayload: parsed.output.encryptedPayload,
        points: parsed.output.points,
        requiresApproval: parsed.output.requiresApproval,
        recurrence: parsed.output.recurrence,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 201);
    })
    .patch("/api/quests/:id", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(updateQuestSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid quest update payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.updateQuest({
        actor: partner.slot,
        id: c.req.param("id"),
        encryptedPayload: parsed.output.encryptedPayload,
        points: parsed.output.points,
        requiresApproval: parsed.output.requiresApproval,
        recurrence: parsed.output.recurrence,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .post("/api/quests/:id/archive", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const partner = c.get("partner");
      const result = await gateway.archiveQuest({
        actor: partner.slot,
        id: c.req.param("id"),
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .post("/api/quests/:id/complete", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
      if (idempotencyKey === undefined || idempotencyKey.length === 0) {
        return c.json({ error: "INVALID_INPUT", message: "Idempotency-Key header required." }, 400);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(completeQuestSchema, rawBody);
      if (!parsed.success) {
        return c.json(
          { error: "INVALID_INPUT", message: "Invalid quest completion payload." },
          400,
        );
      }
      const partner = c.get("partner");
      const result = await gateway.completeQuest({
        actor: partner.slot,
        questId: c.req.param("id"),
        entryId: parsed.output.entryId,
        submissionId: parsed.output.submissionId,
        encryptedNote: parsed.output.encryptedNote,
        encryptedActivityMeta: parsed.output.encryptedActivityMeta,
        idempotencyKey,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(
        {
          household: result.data.household,
          quest: result.data.quest,
          entry: result.data.entry,
        },
        200,
      );
    })
    .post("/api/quests/:id/approve", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
      if (idempotencyKey === undefined || idempotencyKey.length === 0) {
        return c.json({ error: "INVALID_INPUT", message: "Idempotency-Key header required." }, 400);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(approveQuestSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid quest approval payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.approveQuest({
        actor: partner.slot,
        questId: c.req.param("id"),
        entryId: parsed.output.entryId,
        encryptedActivityMeta: parsed.output.encryptedActivityMeta,
        idempotencyKey,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(
        {
          household: result.data.household,
          quest: result.data.quest,
          entry: result.data.entry,
        },
        200,
      );
    })
    .post("/api/quests/:id/reject", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(rejectQuestSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid quest rejection payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.rejectQuest({
        actor: partner.slot,
        questId: c.req.param("id"),
        encryptedRejectionNote: parsed.output.encryptedRejectionNote,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(
        {
          household: result.data.household,
          quest: result.data.quest,
          entry: result.data.entry,
        },
        200,
      );
    })
    .get("/api/shop", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const includeInactive = c.req.query("includeInactive") === "true";
      const result = await gateway.listShop(includeInactive);
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .post("/api/rewards", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(createRewardSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid reward payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.createReward({
        actor: partner.slot,
        id: parsed.output.id,
        encryptedPayload: parsed.output.encryptedPayload,
        cost: parsed.output.cost,
        stockRemaining: parsed.output.stockRemaining,
        cooldownHours: parsed.output.cooldownHours,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 201);
    })
    .patch("/api/rewards/:id", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(updateRewardSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid reward update payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.updateReward({
        actor: partner.slot,
        id: c.req.param("id"),
        encryptedPayload: parsed.output.encryptedPayload,
        cost: parsed.output.cost,
        stockRemaining: parsed.output.stockRemaining,
        cooldownHours: parsed.output.cooldownHours,
        active: parsed.output.active,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .post("/api/rewards/:id/redeem", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
      if (idempotencyKey === undefined || idempotencyKey.length === 0) {
        return c.json({ error: "INVALID_INPUT", message: "Idempotency-Key header required." }, 400);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(redeemRewardSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid redemption payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.redeemReward({
        actor: partner.slot,
        rewardId: c.req.param("id"),
        redemptionId: parsed.output.redemptionId,
        entryId: parsed.output.entryId,
        encryptedSnapshot: parsed.output.encryptedSnapshot,
        encryptedActivityMeta: parsed.output.encryptedActivityMeta,
        idempotencyKey,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(
        {
          household: result.data.household,
          reward: result.data.reward,
          redemption: result.data.redemption,
          entry: result.data.entry,
        },
        201,
      );
    })
    .post("/api/redemptions/:id/fulfill", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
      if (idempotencyKey === undefined || idempotencyKey.length === 0) {
        return c.json({ error: "INVALID_INPUT", message: "Idempotency-Key header required." }, 400);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(fulfillRedemptionSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid fulfill payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.fulfillRedemption({
        actor: partner.slot,
        redemptionId: c.req.param("id"),
        encryptedResolvedNote: parsed.output.encryptedResolvedNote,
        idempotencyKey,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(
        {
          household: result.data.household,
          reward: result.data.reward,
          redemption: result.data.redemption,
          entry: result.data.entry,
        },
        200,
      );
    })
    .post("/api/redemptions/:id/refund", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
      if (idempotencyKey === undefined || idempotencyKey.length === 0) {
        return c.json({ error: "INVALID_INPUT", message: "Idempotency-Key header required." }, 400);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(refundRedemptionSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid refund payload." }, 400);
      }
      const partner = c.get("partner");
      const result = await gateway.refundRedemption({
        actor: partner.slot,
        redemptionId: c.req.param("id"),
        entryId: parsed.output.entryId,
        encryptedResolvedNote: parsed.output.encryptedResolvedNote,
        encryptedActivityMeta: parsed.output.encryptedActivityMeta,
        idempotencyKey,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(
        {
          household: result.data.household,
          reward: result.data.reward,
          redemption: result.data.redemption,
          entry: result.data.entry,
        },
        200,
      );
    })
    .get("/api/push/config", (c) => {
      const publicKey = c.env.VAPID_PUBLIC_KEY?.trim() ?? "";
      return c.json(
        {
          vapidPublicKey: publicKey.length > 0 ? publicKey : null,
          configured: isVapidConfigured(c.env),
        },
        200,
      );
    })
    .get("/api/push/subscriptions", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      const partner = c.get("partner");
      const result = await gateway.listPushSubscriptions(partner.slot);
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .post("/api/push/subscriptions", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(registerPushSubscriptionSchema, rawBody);
      if (!parsed.success) {
        return c.json(
          { error: "INVALID_INPUT", message: "Invalid push subscription payload." },
          400,
        );
      }
      const partner = c.get("partner");
      const result = await gateway.registerPushSubscription({
        actor: partner.slot,
        id: crypto.randomUUID(),
        endpoint: parsed.output.endpoint,
        p256dh: parsed.output.p256dh,
        auth: parsed.output.auth,
        enabledEvents: parsed.output.enabledEvents,
      });
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .delete("/api/push/subscriptions", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(unregisterPushSubscriptionSchema, rawBody);
      if (!parsed.success) {
        return c.json(
          { error: "INVALID_INPUT", message: "Invalid push unsubscribe payload." },
          400,
        );
      }
      const partner = c.get("partner");
      const result = await gateway.unregisterPushSubscription(partner.slot, parsed.output.endpoint);
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    })
    .post("/api/push/notify", async (c) => {
      const gateway = resolveGateway(c.env);
      if (gateway === null) {
        return c.text("Not Found", 404);
      }
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "INVALID_INPUT", message: "Invalid JSON body." }, 400);
      }
      const parsed = v.safeParse(notifyPushSchema, rawBody);
      if (!parsed.success) {
        return c.json({ error: "INVALID_INPUT", message: "Invalid push notify payload." }, 400);
      }
      const partner = c.get("partner");
      const targetSlot: PartnerSlot =
        parsed.output.eventType === "test_push"
          ? partner.slot
          : partner.slot === "partner_a"
            ? "partner_b"
            : "partner_a";
      const result = await gateway.dispatchEncryptedPush(
        {
          targetSlot,
          eventId: parsed.output.eventId,
          eventType: parsed.output.eventType,
          encryptedEnvelope: parsed.output.encryptedEnvelope,
        },
        {
          VAPID_PUBLIC_KEY: c.env.VAPID_PUBLIC_KEY,
          VAPID_PRIVATE_KEY: c.env.VAPID_PRIVATE_KEY,
          VAPID_SUBJECT: c.env.VAPID_SUBJECT,
        },
      );
      if (!result.ok) {
        return c.json(
          { error: result.code, message: result.message },
          domainErrorStatus(result.code),
        );
      }
      return c.json(result.data, 200);
    });
}

export type WorkerAppType = ReturnType<typeof buildWorkerRoutes>;

export function createWorkerRoutes(
  resolveGateway: (env: WorkerRouteBindings) => HouseholdDoGateway | null,
  authOptions: AccessAuthenticatorOptions = {},
): WorkerAppType {
  return buildWorkerRoutes(resolveGateway, authOptions);
}
