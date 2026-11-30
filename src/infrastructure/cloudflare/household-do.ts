import { DurableObject } from "cloudflare:workers";
import { createHealthStatus, type HealthStatus } from "../../domain/shared/health";

export class HouseholdDurableObject extends DurableObject<Env> {
  public checkHealth(): HealthStatus {
    const row = this.ctx.storage.sql.exec<{ ok: number }>("SELECT 1 AS ok").one();
    return createHealthStatus(row.ok);
  }
}
