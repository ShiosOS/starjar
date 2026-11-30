import { Hono } from "hono";
import * as v from "valibot";
import type { AuthenticatedPartner } from "../../domain/household/partner-slot";
import type { DomainErrorCode } from "../../domain/shared/errors";
import { assertNever } from "../../domain/shared/exhaustive";
import {
  AccessJwtAuthenticator,
  type AccessAuthenticatorOptions,
  type AuthEnvConfig,
} from "./access-auth";
import { HouseholdDurableObject } from "./household-do";

export { HouseholdDurableObject };

const HOUSEHOLD_INSTANCE_NAME = "household-primary";

export interface WorkerEnv extends AuthEnvConfig {
  readonly HOUSEHOLD_DO?: DurableObjectNamespace<HouseholdDurableObject>;
}

interface WorkerVariables {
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

export function createWorkerApp(
  authOptions: AccessAuthenticatorOptions = {},
): Hono<{ Bindings: WorkerEnv; Variables: WorkerVariables }> {
  const authenticator = new AccessJwtAuthenticator(authOptions);
  const app = new Hono<{ Bindings: WorkerEnv; Variables: WorkerVariables }>();

  app.get("/api/health", async (c) => {
    const binding = c.env.HOUSEHOLD_DO;
    if (binding === undefined) {
      return c.text("Not Found", 404);
    }
    const stub = binding.get(binding.idFromName(HOUSEHOLD_INSTANCE_NAME));
    const status = await stub.checkHealth();
    return c.json(status, 200);
  });

  app.use("/api/*", async (c, next) => {
    const partner = await authenticator.authenticate(c.req.raw, c.env);
    if (partner === null) {
      return c.text("Not Found", 404);
    }
    c.set("partner", partner);
    await next();
    return;
  });

  app.get("/api/me", (c) => {
    return c.json(c.get("partner"), 200);
  });

  app.get("/api/household", async (c) => {
    const binding = c.env.HOUSEHOLD_DO;
    if (binding === undefined) {
      return c.text("Not Found", 404);
    }
    const stub = binding.get(binding.idFromName(HOUSEHOLD_INSTANCE_NAME));
    const result = await stub.getHousehold();
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message },
        domainErrorStatus(result.code),
      );
    }
    return c.json(result.data, 200);
  });

  app.post("/api/household/init", async (c) => {
    const binding = c.env.HOUSEHOLD_DO;
    if (binding === undefined) {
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

    const stub = binding.get(binding.idFromName(HOUSEHOLD_INSTANCE_NAME));
    const result = await stub.initializeHousehold(parsed.output);
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message },
        domainErrorStatus(result.code),
      );
    }
    return c.json(result.data, 201);
  });

  app.patch("/api/household/profile", async (c) => {
    const binding = c.env.HOUSEHOLD_DO;
    if (binding === undefined) {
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

    const stub = binding.get(binding.idFromName(HOUSEHOLD_INSTANCE_NAME));
    const result = await stub.updateHouseholdProfile(command);
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message },
        domainErrorStatus(result.code),
      );
    }
    return c.json(result.data, 200);
  });

  return app;
}

export default createWorkerApp();
