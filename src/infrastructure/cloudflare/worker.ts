import { Hono } from "hono";
import { HouseholdDurableObject } from "./household-do";

export { HouseholdDurableObject };

const HOUSEHOLD_INSTANCE_NAME = "household-primary";

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", async (c) => {
  const id = c.env.HOUSEHOLD_DO.idFromName(HOUSEHOLD_INSTANCE_NAME);
  const stub = c.env.HOUSEHOLD_DO.get(id);
  const status = await stub.checkHealth();
  return c.json(status, 200);
});

export default app;
