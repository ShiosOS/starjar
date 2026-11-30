import * as v from "valibot";
import type { HealthClientPort } from "../../application/health/health-port";
import { createHealthStatus, type HealthStatus } from "../../domain/shared/health";

const healthResponseSchema = v.object({
  ok: v.literal(true),
  service: v.literal("our-points"),
  sqlite: v.number(),
});

export function createHttpHealthClient(): HealthClientPort {
  return {
    async checkHealth(): Promise<HealthStatus> {
      const response = await fetch("/api/health", {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`Health check failed with status ${response.status}.`);
      }
      const parsed = v.parse(healthResponseSchema, await response.json());
      return createHealthStatus(parsed.sqlite);
    },
  };
}
