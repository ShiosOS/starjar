import { validatePositivePointAmount } from "../activity/activity-entry";
import type { MemberSlot } from "../household/member-slot";
import type { CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";

export const REDEMPTION_STATUSES = ["pending", "fulfilled", "refunded"] as const;
export type RedemptionStatus = (typeof REDEMPTION_STATUSES)[number];

export function parseRedemptionStatus(raw: string): RedemptionStatus | null {
  for (const status of REDEMPTION_STATUSES) {
    if (status === raw) {
      return status;
    }
  }
  return null;
}

export interface RedemptionSnapshot {
  readonly id: string;
  readonly rewardId: string;
  readonly encryptedSnapshot: CipherEnvelope;
  readonly cost: number;
  readonly status: RedemptionStatus;
  readonly redeemedBy: MemberSlot;
  readonly redeemedByMemberId?: string;
  readonly resolvedNoteEnc: CipherEnvelope | null;
  readonly createdAt: number;
  readonly resolvedAt: number | null;
}

export interface CreatePendingRedemptionInput {
  readonly id: string;
  readonly rewardId: string;
  readonly encryptedSnapshot: CipherEnvelope;
  readonly cost: number;
  readonly redeemedBy: MemberSlot;
  readonly redeemedByMemberId?: string;
  readonly nowMs: number;
}

function validateId(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new DomainError("INVALID_INPUT", `${label} must be between 1 and 64 characters.`);
  }
  return trimmed;
}

export class Redemption {
  readonly #id: string;
  readonly #rewardId: string;
  readonly #encryptedSnapshot: CipherEnvelope;
  readonly #cost: number;
  #status: RedemptionStatus;
  readonly #redeemedBy: MemberSlot;
  readonly #redeemedByMemberId: string | undefined;
  #resolvedNoteEnc: CipherEnvelope | null;
  readonly #createdAt: number;
  #resolvedAt: number | null;

  private constructor(snapshot: RedemptionSnapshot) {
    this.#id = snapshot.id;
    this.#rewardId = snapshot.rewardId;
    this.#encryptedSnapshot = snapshot.encryptedSnapshot;
    this.#cost = snapshot.cost;
    this.#status = snapshot.status;
    this.#redeemedBy = snapshot.redeemedBy;
    this.#redeemedByMemberId = snapshot.redeemedByMemberId;
    this.#resolvedNoteEnc = snapshot.resolvedNoteEnc;
    this.#createdAt = snapshot.createdAt;
    this.#resolvedAt = snapshot.resolvedAt;
  }

  public static createPending(input: CreatePendingRedemptionInput): Redemption {
    return new Redemption({
      id: validateId(input.id, "Redemption ID"),
      rewardId: validateId(input.rewardId, "Reward ID"),
      encryptedSnapshot: input.encryptedSnapshot,
      cost: validatePositivePointAmount(input.cost),
      status: "pending",
      redeemedBy: input.redeemedBy,
      ...(input.redeemedByMemberId !== undefined
        ? { redeemedByMemberId: input.redeemedByMemberId }
        : {}),
      resolvedNoteEnc: null,
      createdAt: input.nowMs,
      resolvedAt: null,
    });
  }

  public static rehydrate(snapshot: RedemptionSnapshot): Redemption {
    return new Redemption(snapshot);
  }

  public fulfill(resolvedNoteEnc: CipherEnvelope | null, nowMs: number): void {
    if (this.#status !== "pending") {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        "Only pending redemptions can be marked fulfilled.",
      );
    }
    this.#status = "fulfilled";
    this.#resolvedNoteEnc = resolvedNoteEnc;
    this.#resolvedAt = nowMs;
  }

  public refund(resolvedNoteEnc: CipherEnvelope | null, nowMs: number): void {
    if (this.#status !== "pending") {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        "Only pending redemptions can be refunded.",
      );
    }
    this.#status = "refunded";
    this.#resolvedNoteEnc = resolvedNoteEnc;
    this.#resolvedAt = nowMs;
  }

  public toSnapshot(): RedemptionSnapshot {
    return {
      id: this.#id,
      rewardId: this.#rewardId,
      encryptedSnapshot: this.#encryptedSnapshot,
      cost: this.#cost,
      status: this.#status,
      redeemedBy: this.#redeemedBy,
      ...(this.#redeemedByMemberId !== undefined
        ? { redeemedByMemberId: this.#redeemedByMemberId }
        : {}),
      resolvedNoteEnc: this.#resolvedNoteEnc,
      createdAt: this.#createdAt,
      resolvedAt: this.#resolvedAt,
    };
  }
}
