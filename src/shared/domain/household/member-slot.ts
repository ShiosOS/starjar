import { DomainError } from "../shared/errors";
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

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function isPlausibleEmail(email: string): boolean {
  const atIndex = email.indexOf("@");
  if (atIndex <= 0 || atIndex !== email.lastIndexOf("@")) {
    return false;
  }
  const domain = email.slice(atIndex + 1);
  return domain.length >= 3 && domain.includes(".") && !email.includes(" ");
}

export class MemberEmailDirectory {
  readonly #memberAEmail: string;
  readonly #memberBEmail: string;

  private constructor(memberAEmail: string, memberBEmail: string) {
    this.#memberAEmail = memberAEmail;
    this.#memberBEmail = memberBEmail;
  }

  public static create(memberAEmail: string, memberBEmail: string): MemberEmailDirectory {
    const normalizedA = normalizeEmail(memberAEmail);
    const normalizedB = normalizeEmail(memberBEmail);

    if (!isPlausibleEmail(normalizedA) || !isPlausibleEmail(normalizedB)) {
      throw new DomainError(
        "INVALID_MEMBER_EMAILS",
        "Both MEMBER_A_EMAIL and MEMBER_B_EMAIL must be valid email addresses.",
      );
    }
    if (normalizedA === normalizedB) {
      throw new DomainError(
        "INVALID_MEMBER_EMAILS",
        "MEMBER_A_EMAIL and MEMBER_B_EMAIL must be distinct.",
      );
    }

    return new MemberEmailDirectory(normalizedA, normalizedB);
  }

  public resolveSlot(email: string): MemberSlot | null {
    const normalized = normalizeEmail(email);
    if (normalized === this.#memberAEmail) {
      return "member_a";
    }
    if (normalized === this.#memberBEmail) {
      return "member_b";
    }
    return null;
  }
}
