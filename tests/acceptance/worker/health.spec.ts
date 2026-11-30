import { exports } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";

const healthSchema = v.object({
  ok: v.literal(true),
  service: v.literal("our-points"),
  sqlite: v.number(),
});

describe("Story 1.1: Worker & SQLite Durable Object Health Endpoint", () => {
  it("executes a live SQLite check inside HouseholdDurableObject on GET /api/health", async () => {
    const response = await exports.default.fetch("http://example.com/api/health");
    expect(response.status).toBe(200);

    const payload = v.parse(healthSchema, await response.json());
    expect(payload).toEqual({
      ok: true,
      service: "our-points",
      sqlite: 1,
    });
  });
});
