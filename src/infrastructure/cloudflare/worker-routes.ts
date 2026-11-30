import { Hono } from "hono";
import * as v from "valibot";
import type {
  HouseholdStateDto,
  InitializeHouseholdCommand,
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
    });
}

export type WorkerAppType = ReturnType<typeof buildWorkerRoutes>;

export function createWorkerRoutes(
  resolveGateway: (env: WorkerRouteBindings) => HouseholdDoGateway | null,
  authOptions: AccessAuthenticatorOptions = {},
): WorkerAppType {
  return buildWorkerRoutes(resolveGateway, authOptions);
}
