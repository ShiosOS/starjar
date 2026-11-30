export interface HealthStatus {
  readonly ok: true;
  readonly service: "our-points";
  readonly sqlite: number;
}

export function createHealthStatus(sqlite: number): HealthStatus {
  if (sqlite !== 1) {
    throw new Error("SQLite health check returned an unexpected value.");
  }
  return {
    ok: true,
    service: "our-points",
    sqlite,
  };
}
