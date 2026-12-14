import { describe, expect, it } from "vitest";
import { otherMemberSlot, parseMemberSlot } from "../../../src/shared/domain/household/member-slot";

describe("MemberSlot", () => {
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
});
