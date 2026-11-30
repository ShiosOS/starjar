import * as v from "valibot";
import type { HealthClientPort } from "../../application/health/health-port";
import { createHealthStatus, type HealthStatus } from "../../domain/shared/health";
import { createApiRpcClient } from "./api-client";

const healthResponseSchema = v.object({
  ok: v.literal(true),
  service: v.literal("our-points"),
  sqlite: v.number(),
});

export function createHttpHealthClient(): HealthClientPort {
  const rpc = createApiRpcClient();

  return {
    async checkHealth(): Promise<HealthStatus> {
      const response = await rpc.api.health.$get();
      if (!response.ok) {
        throw new Error(`Health check failed with status ${response.status}.`);
      }
      const parsed = v.parse(healthResponseSchema, await response.json());
      return createHealthStatus(parsed.sqlite);
    },
  };
}
