import { validatePositivePointAmount } from "../activity/activity-entry";
import type { CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";

export interface HouseRulePayload {
  readonly title: string;
  readonly detail: string;
}

export interface HouseRuleSnapshot {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly defaultBonusPoints: number | null;
  readonly defaultDeductionPoints: number | null;
  readonly sortOrder: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface CreateHouseRuleInput {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly defaultBonusPoints: number | null;
  readonly defaultDeductionPoints: number | null;
  readonly sortOrder: number;
  readonly nowMs: number;
}

export interface UpdateHouseRuleInput {
  readonly encryptedPayload: CipherEnvelope;
  readonly defaultBonusPoints: number | null;
  readonly defaultDeductionPoints: number | null;
  readonly nowMs: number;
}

const MAX_RULE_TITLE = 80;
const MAX_RULE_DETAIL = 280;

export function validateHouseRulePayload(payload: HouseRulePayload): HouseRulePayload {
  const title = payload.title.trim();
  if (title.length === 0) {
    throw new DomainError("INVALID_INPUT", "Rule title is required.");
  }
  if (title.length > MAX_RULE_TITLE) {
    throw new DomainError(
      "INVALID_INPUT",
      `Rule title must be ${MAX_RULE_TITLE} characters or fewer.`,
    );
  }
  const detail = payload.detail.trim();
  if (detail.length > MAX_RULE_DETAIL) {
    throw new DomainError(
      "INVALID_INPUT",
      `Rule details must be ${MAX_RULE_DETAIL} characters or fewer.`,
    );
  }
  return { title, detail };
}

function validateOptionalPoints(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  return validatePositivePointAmount(value);
}

export class HouseRule {
  readonly #id: string;
  #encryptedPayload: CipherEnvelope;
  #defaultBonusPoints: number | null;
  #defaultDeductionPoints: number | null;
  readonly #sortOrder: number;
  readonly #createdAt: number;
  #updatedAt: number;

  private constructor(snapshot: HouseRuleSnapshot) {
    this.#id = snapshot.id;
    this.#encryptedPayload = snapshot.encryptedPayload;
    this.#defaultBonusPoints = snapshot.defaultBonusPoints;
    this.#defaultDeductionPoints = snapshot.defaultDeductionPoints;
    this.#sortOrder = snapshot.sortOrder;
    this.#createdAt = snapshot.createdAt;
    this.#updatedAt = snapshot.updatedAt;
  }

  public static create(input: CreateHouseRuleInput): HouseRule {
    const id = input.id.trim();
    if (id.length === 0 || id.length > 128) {
      throw new DomainError("INVALID_INPUT", "Rule ID must be between 1 and 128 characters.");
    }
    return new HouseRule({
      id,
      encryptedPayload: input.encryptedPayload,
      defaultBonusPoints: validateOptionalPoints(input.defaultBonusPoints),
      defaultDeductionPoints: validateOptionalPoints(input.defaultDeductionPoints),
      sortOrder: input.sortOrder,
      createdAt: input.nowMs,
      updatedAt: input.nowMs,
    });
  }

  public static rehydrate(snapshot: HouseRuleSnapshot): HouseRule {
    return new HouseRule(snapshot);
  }

  public update(input: UpdateHouseRuleInput): void {
    this.#encryptedPayload = input.encryptedPayload;
    this.#defaultBonusPoints = validateOptionalPoints(input.defaultBonusPoints);
    this.#defaultDeductionPoints = validateOptionalPoints(input.defaultDeductionPoints);
    this.#updatedAt = input.nowMs;
  }

  public toSnapshot(): HouseRuleSnapshot {
    return {
      id: this.#id,
      encryptedPayload: this.#encryptedPayload,
      defaultBonusPoints: this.#defaultBonusPoints,
      defaultDeductionPoints: this.#defaultDeductionPoints,
      sortOrder: this.#sortOrder,
      createdAt: this.#createdAt,
      updatedAt: this.#updatedAt,
    };
  }
}
