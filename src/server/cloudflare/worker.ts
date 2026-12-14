import { Hono } from "hono";
import {
  initializeHouseholdBodySchema,
  inviteMemberBodySchema,
  registerPushSubscriptionBodySchema,
  unregisterPushSubscriptionBodySchema,
  updateMemberBodySchema,
} from "../../shared/contracts/wire-schemas";
import { AccessJwtAuthenticator, type AccessAuthenticatorOptions } from "./access-auth";
import { AUTHENTICATED_MEMBER_HEADER, HouseholdDurableObject } from "./household-do";
import { isVapidConfigured } from "./vapid-push-adapter";
import {
  actorMemberId,
  parseJsonBody,
  resolveHouseholdStub,
  respondDoResult,
  SECURITY_HEADERS,
  type RouteVariables,
  type WorkerEnv,
  type WorkerHono,
} from "./worker-helpers";
import { registerJarRoutes } from "./worker-jar-routes";

export { HouseholdDurableObject, type WorkerEnv };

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

function registerInstanceRoutes(app: WorkerHono): void {
  app.get("/api/ws", (c) => {
    const headers = new Headers(c.req.raw.headers);
    headers.set(AUTHENTICATED_MEMBER_HEADER, actorMemberId(c));
    return c
      .get("householdDo")
      .fetch(new Request(c.req.raw.url, { method: c.req.raw.method, headers }));
  });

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
    if (stub === null) {
      return c.text("Not Found", 404);
    }
    const member = await stub.resolveAuthenticatedMember(identity, {
      adminEmail: c.env.ADMIN_EMAIL,
      devMode: c.env.DEV_AUTH_BYPASS === "true",
    });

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
  registerJarRoutes(app);
  registerInstanceRoutes(app);

  return app;
}

export type WorkerAppType = ReturnType<typeof buildWorkerApp>;

export function createWorkerApp(authOptions: AccessAuthenticatorOptions = {}): WorkerAppType {
  return buildWorkerApp(authOptions);
}

export default createWorkerApp();
