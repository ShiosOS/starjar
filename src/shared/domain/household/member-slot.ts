import { assertNever } from "../shared/exhaustive";

export const MEMBER_SLOTS = ["member_a", "member_b"] as const;
export type MemberSlot = (typeof MEMBER_SLOTS)[number];

export interface AuthenticatedMember {
  readonly slot: MemberSlot;
  readonly devMode: boolean;
  readonly memberId?: string;
  readonly email?: string;
  readonly isAdmin?: boolean;
  readonly canCreateJars?: boolean;
}

export function otherMemberSlot(slot: MemberSlot): MemberSlot {
  switch (slot) {
    case "member_a":
      return "member_b";
    case "member_b":
      return "member_a";
    default:
      return assertNever(slot, "Unhandled member slot");
  }
}

export function parseMemberSlot(value: string): MemberSlot | null {
  if (value === "member_a" || value === "member_b") {
    return value;
  }
  return null;
}
