import { describe, expect, it } from "vitest";
import { createHealthStatus } from "../../../src/shared/domain/shared/health";

describe("createHealthStatus", () => {
  it("constructs a healthy status when SQLite returns 1", () => {
    expect(createHealthStatus(1)).toEqual({
      ok: true,
      service: "our-points",
      sqlite: 1,
    });
  });

  it("rejects unexpected SQLite probe results", () => {
    expect(() => createHealthStatus(0)).toThrow(
      "SQLite health check returned an unexpected value.",
    );
  });
});
