import { describe, expect, it } from "vitest";
import { assertNever } from "../../../src/shared/domain/shared/exhaustive";

type Role = "assigner" | "earner";

function describeRole(role: Role): string {
  switch (role) {
    case "assigner":
      return "Assigner";
    case "earner":
      return "Earner";
    default:
      return assertNever(role, "Unhandled role");
  }
}

describe("assertNever", () => {
  it("enforces exhaustive handling of discriminated unions", () => {
    expect(describeRole("assigner")).toBe("Assigner");
    expect(describeRole("earner")).toBe("Earner");
  });
});
