import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { HealthStatus } from "../../../src/domain/shared/health";

describe("Story 1.1: Worker & SQLite Durable Object Health Endpoint", () => {
  it("executes a live SQLite check inside HouseholdDurableObject on GET /api/health", async () => {
    const response = await exports.default.fetch("http://example.com/api/health");
    expect(response.status).toBe(200);

    const payload = (await response.json()) as HealthStatus;
    expect(payload).toEqual({
      ok: true,
      service: "our-points",
      sqlite: 1,
    });
  });
});
