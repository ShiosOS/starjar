import { DomainError } from "../shared/errors";
import { assertNever } from "../shared/exhaustive";

export const PARTNER_SLOTS = ["partner_a", "partner_b"] as const;
export type PartnerSlot = (typeof PARTNER_SLOTS)[number];

export interface AuthenticatedPartner {
  readonly slot: PartnerSlot;
  readonly devMode: boolean;
}

export function otherPartnerSlot(slot: PartnerSlot): PartnerSlot {
  switch (slot) {
    case "partner_a":
      return "partner_b";
    case "partner_b":
      return "partner_a";
    default:
      return assertNever(slot, "Unhandled partner slot");
  }
}

export function parsePartnerSlot(value: string): PartnerSlot | null {
  if (value === "partner_a" || value === "partner_b") {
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

export class PartnerEmailDirectory {
  readonly #partnerAEmail: string;
  readonly #partnerBEmail: string;

  private constructor(partnerAEmail: string, partnerBEmail: string) {
    this.#partnerAEmail = partnerAEmail;
    this.#partnerBEmail = partnerBEmail;
  }

  public static create(partnerAEmail: string, partnerBEmail: string): PartnerEmailDirectory {
    const normalizedA = normalizeEmail(partnerAEmail);
    const normalizedB = normalizeEmail(partnerBEmail);

    if (!isPlausibleEmail(normalizedA) || !isPlausibleEmail(normalizedB)) {
      throw new DomainError(
        "INVALID_PARTNER_EMAILS",
        "Both PARTNER_A_EMAIL and PARTNER_B_EMAIL must be valid email addresses.",
      );
    }
    if (normalizedA === normalizedB) {
      throw new DomainError(
        "INVALID_PARTNER_EMAILS",
        "PARTNER_A_EMAIL and PARTNER_B_EMAIL must be distinct.",
      );
    }

    return new PartnerEmailDirectory(normalizedA, normalizedB);
  }

  public resolveSlot(email: string): PartnerSlot | null {
    const normalized = normalizeEmail(email);
    if (normalized === this.#partnerAEmail) {
      return "partner_a";
    }
    if (normalized === this.#partnerBEmail) {
      return "partner_b";
    }
    return null;
  }
}
