import { type Context, type Hono } from "hono";
import * as v from "valibot";
import { notifyPushBodySchema } from "../../shared/contracts/wire-schemas";
import type { AuthenticatedMember } from "../../shared/domain/household/member-slot";
import type { DomainErrorCode } from "../../shared/domain/shared/errors";
import { assertNever } from "../../shared/domain/shared/exhaustive";
import type { AuthEnvConfig } from "./access-auth";
import type { DoResult, HouseholdDurableObject } from "./household-do";
import type { VapidEnvConfig } from "./vapid-push-adapter";

const HOUSEHOLD_INSTANCE_NAME = "household-primary";

export interface WorkerEnv extends AuthEnvConfig, VapidEnvConfig {
  readonly HOUSEHOLD_DO?: DurableObjectNamespace<HouseholdDurableObject>;
}

export interface RouteVariables {
  member: AuthenticatedMember;
  householdDo: DurableObjectStub<HouseholdDurableObject>;
}

export type WorkerHono = Hono<{ Bindings: WorkerEnv; Variables: RouteVariables }>;
export type AppContext = Context<{ Bindings: WorkerEnv; Variables: RouteVariables }>;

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
      return 400;
    default:
      return assertNever(code, "Unhandled domain error code");
  }
}

export function parseOptionalPositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : undefined;
}

export function parseSyncOptions(c: AppContext): {
  readonly includeArchivedQuests: boolean;
  readonly includeInactiveRewards: boolean;
  readonly activityLimit?: number;
} {
  const includeArchivedQuests = c.req.query("includeArchived") === "true";
  const includeInactiveRewards = c.req.query("includeInactive") === "true";
  const activityLimit = parseOptionalPositiveInt(c.req.query("activityLimit"));
  return activityLimit !== undefined
    ? { includeArchivedQuests, includeInactiveRewards, activityLimit }
    : { includeArchivedQuests, includeInactiveRewards };
}

export function resolveHouseholdStub(
  env: WorkerEnv,
): DurableObjectStub<HouseholdDurableObject> | null {
  const binding = env.HOUSEHOLD_DO;
  if (binding === undefined) {
    return null;
  }
  return binding.get(binding.idFromName(HOUSEHOLD_INSTANCE_NAME));
}

export function actorMemberId(c: AppContext): string {
  const member = c.get("member");
  return member.memberId ?? member.slot;
}

export async function parseJsonBody<T>(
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

export function requireIdempotencyKey(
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

export function respondDoResult<T>(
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

export async function handlePushNotify(c: AppContext, jarId: string): Promise<Response> {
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
