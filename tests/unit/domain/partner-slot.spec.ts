import { describe, expect, it } from "vitest";
import {
  PartnerEmailDirectory,
  otherPartnerSlot,
  parsePartnerSlot,
} from "../../../src/shared/domain/household/partner-slot";
import { DomainError } from "../../../src/shared/domain/shared/errors";

describe("PartnerSlot & PartnerEmailDirectory", () => {
  it("switches cleanly between partner_a and partner_b", () => {
    expect(otherPartnerSlot("partner_a")).toBe("partner_b");
    expect(otherPartnerSlot("partner_b")).toBe("partner_a");
  });

  it("parses only valid partner slots", () => {
    expect(parsePartnerSlot("partner_a")).toBe("partner_a");
    expect(parsePartnerSlot("partner_b")).toBe("partner_b");
    expect(parsePartnerSlot("admin")).toBeNull();
    expect(parsePartnerSlot("")).toBeNull();
  });

  it("resolves partner emails case-insensitively and ignores whitespace", () => {
    const directory = PartnerEmailDirectory.create("  Alice@Example.com ", "bob@example.com");
    expect(directory.resolveSlot("alice@example.com")).toBe("partner_a");
    expect(directory.resolveSlot("  BOB@EXAMPLE.COM  ")).toBe("partner_b");
    expect(directory.resolveSlot("stranger@example.com")).toBeNull();
  });

  it("rejects empty, malformed, or duplicate partner emails", () => {
    expect(() => PartnerEmailDirectory.create("", "bob@example.com")).toThrow(DomainError);
    expect(() => PartnerEmailDirectory.create("not-an-email", "bob@example.com")).toThrow(
      DomainError,
    );
    expect(() => PartnerEmailDirectory.create("alice@example.com", "ALICE@example.com")).toThrow(
      DomainError,
    );
  });
});
