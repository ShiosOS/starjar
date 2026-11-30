import { describe, expect, it } from "vitest";
import {
  MemberEmailDirectory,
  otherMemberSlot,
  parseMemberSlot,
} from "../../../src/shared/domain/household/member-slot";
import { DomainError } from "../../../src/shared/domain/shared/errors";

describe("MemberSlot & MemberEmailDirectory", () => {
  it("switches cleanly between member_a and member_b", () => {
    expect(otherMemberSlot("member_a")).toBe("member_b");
    expect(otherMemberSlot("member_b")).toBe("member_a");
  });

  it("parses only valid member slots", () => {
    expect(parseMemberSlot("member_a")).toBe("member_a");
    expect(parseMemberSlot("member_b")).toBe("member_b");
    expect(parseMemberSlot("admin")).toBeNull();
    expect(parseMemberSlot("")).toBeNull();
  });

  it("resolves member emails case-insensitively and ignores whitespace", () => {
    const directory = MemberEmailDirectory.create("  Alice@Example.com ", "bob@example.com");
    expect(directory.resolveSlot("alice@example.com")).toBe("member_a");
    expect(directory.resolveSlot("  BOB@EXAMPLE.COM  ")).toBe("member_b");
    expect(directory.resolveSlot("stranger@example.com")).toBeNull();
  });

  it("rejects empty, malformed, or duplicate member emails", () => {
    expect(() => MemberEmailDirectory.create("", "bob@example.com")).toThrow(DomainError);
    expect(() => MemberEmailDirectory.create("not-an-email", "bob@example.com")).toThrow(
      DomainError,
    );
    expect(() => MemberEmailDirectory.create("alice@example.com", "ALICE@example.com")).toThrow(
      DomainError,
    );
  });
});
