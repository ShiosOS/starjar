import type { HealthStatus } from "../../domain/shared/health";

export interface HealthClientPort {
  checkHealth(): Promise<HealthStatus>;
}
