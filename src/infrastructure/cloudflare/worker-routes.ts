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
import type { AuthenticatedPartner } from "../../domain/household/partner-slot";
import type { DomainErrorCode } from "../../domain/shared/errors";
import { assertNever } from "../../domain/shared/exhaustive";
import type { HealthStatus } from "../../domain/shared/health";
import {
  AccessJwtAuthenticator,
  type AccessAuthenticatorOptions,
  type AuthEnvConfig,
} from "./access-auth";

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
  connectWebSocket(request: Request): Promise<Response>;
}

export interface WorkerRouteBindings extends AuthEnvConfig {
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
    });
}

export type WorkerAppType = ReturnType<typeof buildWorkerRoutes>;

export function createWorkerRoutes(
  resolveGateway: (env: WorkerRouteBindings) => HouseholdDoGateway | null,
  authOptions: AccessAuthenticatorOptions = {},
): WorkerAppType {
  return buildWorkerRoutes(resolveGateway, authOptions);
}
