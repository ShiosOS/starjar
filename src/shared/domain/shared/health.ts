export interface HealthStatus {
  readonly ok: true;
  readonly service: "starjar";
  readonly sqlite: number;
}

export function createHealthStatus(sqlite: number): HealthStatus {
  if (sqlite !== 1) {
    throw new Error("SQLite health check returned an unexpected value.");
  }
  return {
    ok: true,
    service: "starjar",
    sqlite,
  };
}
