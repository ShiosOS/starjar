import { validatePositivePointAmount } from "../activity/activity-entry";
import type { CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";

const MS_PER_HOUR = 60 * 60 * 1000;

export interface RewardPayload {
  readonly title: string;
  readonly description: string;
}

export function validateRewardPayload(payload: RewardPayload): RewardPayload {
  const title = payload.title.trim();
  if (title.length === 0 || title.length > 80) {
    throw new DomainError("INVALID_INPUT", "Reward title must be between 1 and 80 characters.");
  }
  const description = payload.description.trim();
  if (description.length > 500) {
    throw new DomainError("INVALID_INPUT", "Reward description must be 500 characters or fewer.");
  }
  return { title, description };
}

export interface RewardSnapshot {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
  readonly lastRedeemedAt: number | null;
  readonly active: boolean;
  readonly sortOrder: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface CreateRewardInput {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
  readonly sortOrder: number;
  readonly nowMs: number;
}

export interface UpdateRewardInput {
  readonly encryptedPayload: CipherEnvelope;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
  readonly active: boolean;
  readonly nowMs: number;
}

function validateRewardId(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new DomainError("INVALID_INPUT", "Reward ID must be between 1 and 64 characters.");
  }
  return trimmed;
}

function validateStockRemaining(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  if (!Number.isInteger(value) || value < 0 || value > 10_000) {
    throw new DomainError("INVALID_INPUT", "Stock limit must be a non-negative integer.");
  }
  return value;
}

function validateCooldownHours(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  if (!Number.isInteger(value) || value < 1 || value > 720) {
    throw new DomainError("INVALID_INPUT", "Cooldown hours must be an integer between 1 and 720.");
  }
  return value;
}

export function cooldownRemainingMs(reward: RewardSnapshot, nowMs: number): number {
  if (reward.cooldownHours === null || reward.lastRedeemedAt === null) {
    return 0;
  }
  const expiresAt = reward.lastRedeemedAt + reward.cooldownHours * MS_PER_HOUR;
  return Math.max(0, expiresAt - nowMs);
}

export class Reward {
  readonly #id: string;
  #encryptedPayload: CipherEnvelope;
  #cost: number;
  #stockRemaining: number | null;
  #cooldownHours: number | null;
  #lastRedeemedAt: number | null;
  #active: boolean;
  readonly #sortOrder: number;
  readonly #createdAt: number;
  #updatedAt: number;

  private constructor(snapshot: RewardSnapshot) {
    this.#id = snapshot.id;
    this.#encryptedPayload = snapshot.encryptedPayload;
    this.#cost = snapshot.cost;
    this.#stockRemaining = snapshot.stockRemaining;
    this.#cooldownHours = snapshot.cooldownHours;
    this.#lastRedeemedAt = snapshot.lastRedeemedAt;
    this.#active = snapshot.active;
    this.#sortOrder = snapshot.sortOrder;
    this.#createdAt = snapshot.createdAt;
    this.#updatedAt = snapshot.updatedAt;
  }

  public static create(input: CreateRewardInput): Reward {
    const id = validateRewardId(input.id);
    const cost = validatePositivePointAmount(input.cost);
    const stockRemaining = validateStockRemaining(input.stockRemaining);
    const cooldownHours = validateCooldownHours(input.cooldownHours);

    return new Reward({
      id,
      encryptedPayload: input.encryptedPayload,
      cost,
      stockRemaining,
      cooldownHours,
      lastRedeemedAt: null,
      active: true,
      sortOrder: input.sortOrder,
      createdAt: input.nowMs,
      updatedAt: input.nowMs,
    });
  }

  public static rehydrate(snapshot: RewardSnapshot): Reward {
    return new Reward(snapshot);
  }

  public update(input: UpdateRewardInput): void {
    this.#cost = validatePositivePointAmount(input.cost);
    this.#stockRemaining = validateStockRemaining(input.stockRemaining);
    this.#cooldownHours = validateCooldownHours(input.cooldownHours);
    this.#encryptedPayload = input.encryptedPayload;
    this.#active = input.active;
    this.#updatedAt = input.nowMs;
  }

  public recordRedemption(nowMs: number): void {
    if (!this.#active) {
      throw new DomainError("INVALID_STATE_TRANSITION", "This reward is currently inactive.");
    }
    if (this.#stockRemaining !== null && this.#stockRemaining <= 0) {
      throw new DomainError("OUT_OF_STOCK", "This reward is out of stock.");
    }
    if (
      this.#cooldownHours !== null &&
      this.#lastRedeemedAt !== null &&
      nowMs < this.#lastRedeemedAt + this.#cooldownHours * MS_PER_HOUR
    ) {
      throw new DomainError("COOLDOWN_ACTIVE", "This reward is still in its cooldown window.");
    }
    if (this.#stockRemaining !== null) {
      this.#stockRemaining -= 1;
    }
    this.#lastRedeemedAt = nowMs;
    this.#updatedAt = nowMs;
  }

  public restoreStockOnRefund(nowMs: number, refundedRedemptionCreatedAt?: number): void {
    let changed = false;
    if (this.#stockRemaining !== null) {
      this.#stockRemaining = Math.min(10_000, this.#stockRemaining + 1);
      changed = true;
    }
    if (
      refundedRedemptionCreatedAt !== undefined &&
      this.#lastRedeemedAt !== null &&
      this.#lastRedeemedAt === refundedRedemptionCreatedAt
    ) {
      this.#lastRedeemedAt = null;
      changed = true;
    }
    if (changed) {
      this.#updatedAt = nowMs;
    }
  }

  public toSnapshot(): RewardSnapshot {
    return {
      id: this.#id,
      encryptedPayload: this.#encryptedPayload,
      cost: this.#cost,
      stockRemaining: this.#stockRemaining,
      cooldownHours: this.#cooldownHours,
      lastRedeemedAt: this.#lastRedeemedAt,
      active: this.#active,
      sortOrder: this.#sortOrder,
      createdAt: this.#createdAt,
      updatedAt: this.#updatedAt,
    };
  }
}
