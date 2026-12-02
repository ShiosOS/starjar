import type { MemberSlot } from "../household/member-slot";
import type { CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";

export const ACTIVITY_TYPES = [
  "quest_completed",
  "quest_approved",
  "bonus_awarded",
  "points_deducted",
  "reward_redeemed",
  "reward_refunded",
  "role_swapped",
  "balance_reset",
  "makeup_cleared",
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const ACTIVITY_REACTIONS = ["❤️", "⭐", "🎉"] as const;

export type ActivityReaction = (typeof ACTIVITY_REACTIONS)[number];

export interface ActivityReactionRecord {
  readonly memberSlot: MemberSlot;
  readonly memberId?: string;
  readonly reaction: ActivityReaction;
  readonly updatedAt: number;
}

export type PointAdjustmentKind = "bonus" | "deduction";

export interface NewActivityEntry {
  readonly id: string;
  readonly entryType: ActivityType;
  readonly delta: number;
  readonly balanceAfter: number;
  readonly actorSlot: MemberSlot;
  readonly actorMemberId?: string;
  readonly refId: string | null;
  readonly encryptedMeta: CipherEnvelope | null;
  readonly createdAt: number;
}

export interface ActivityEntry extends NewActivityEntry {
  readonly seq: number;
  readonly reactions: readonly ActivityReactionRecord[];
}

const MAX_POINT_AMOUNT = 1_000_000;
const MAX_NOTE_LENGTH = 280;

export function parseActivityType(value: string): ActivityType | null {
  for (const candidate of ACTIVITY_TYPES) {
    if (candidate === value) {
      return candidate;
    }
  }
  return null;
}

export function parseActivityReaction(raw: string): ActivityReaction | null {
  for (const candidate of ACTIVITY_REACTIONS) {
    if (candidate === raw) {
      return candidate;
    }
  }
  return null;
}

export function validatePositivePointAmount(amount: number): number {
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_POINT_AMOUNT) {
    throw new DomainError(
      "INVALID_INPUT",
      `Point amount must be a whole number between 1 and ${MAX_POINT_AMOUNT}.`,
    );
  }
  return amount;
}

export function validateOptionalNote(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw new DomainError("INVALID_INPUT", `Note must be ${MAX_NOTE_LENGTH} characters or fewer.`);
  }
  return trimmed;
}
