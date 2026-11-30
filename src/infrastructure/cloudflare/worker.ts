import { Hono } from "hono";
import type { AuthenticatedPartner } from "../../domain/household/partner-slot";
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
    const id = binding.idFromName(HOUSEHOLD_INSTANCE_NAME);
    const stub = binding.get(id);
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

  return app;
}

export default createWorkerApp();
