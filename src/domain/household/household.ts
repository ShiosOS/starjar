import {
  validatePositivePointAmount,
  type NewActivityEntry,
  type PointAdjustmentKind,
} from "../activity/activity-entry";
import { assertValidKeyFingerprint, type CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";
import type { PartnerSlot } from "./partner-slot";

export type HouseholdRole = "assigner" | "earner";

export interface HouseholdProfile {
  readonly partnerAName: string;
  readonly partnerBName: string;
  readonly assignerRoleLabel: string;
  readonly earnerRoleLabel: string;
  readonly currencyName: string;
  readonly currencyEmoji: string;
}

export const DEFAULT_HOUSEHOLD_PROFILE: HouseholdProfile = {
  partnerAName: "Partner A",
  partnerBName: "Partner B",
  assignerRoleLabel: "Assigner",
  earnerRoleLabel: "Earner",
  currencyName: "Points",
  currencyEmoji: "✨",
};

export interface HouseholdSnapshot {
  readonly assignerSlot: PartnerSlot;
  readonly balance: number;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
  readonly version: number;
  readonly updatedAt: number;
}

export interface InitializeHouseholdInput {
  readonly assignerSlot: PartnerSlot;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
  readonly nowMs: number;
}

export interface AdjustPointsInput {
  readonly actor: PartnerSlot;
  readonly kind: PointAdjustmentKind;
  readonly amount: number;
  readonly entryId: string;
  readonly encryptedMeta: CipherEnvelope | null;
  readonly nowMs: number;
}

function validateLabel(raw: string, fieldName: string, maxLength: number): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new DomainError(
      "INVALID_INPUT",
      `${fieldName} must be between 1 and ${maxLength} characters.`,
    );
  }
  return trimmed;
}

function validateTimezone(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new DomainError("INVALID_INPUT", "Timezone must be a non-empty IANA timezone name.");
  }
  return trimmed;
}

export function validateHouseholdProfile(profile: HouseholdProfile): HouseholdProfile {
  return {
    partnerAName: validateLabel(profile.partnerAName, "Partner A name", 40),
    partnerBName: validateLabel(profile.partnerBName, "Partner B name", 40),
    assignerRoleLabel: validateLabel(profile.assignerRoleLabel, "Assigner role label", 32),
    earnerRoleLabel: validateLabel(profile.earnerRoleLabel, "Earner role label", 32),
    currencyName: validateLabel(profile.currencyName, "Currency name", 24),
    currencyEmoji: validateLabel(profile.currencyEmoji, "Currency emoji", 12),
  };
}

export class Household {
  readonly #assignerSlot: PartnerSlot;
  #balance: number;
  readonly #keyFingerprint: string;
  #encryptedProfile: CipherEnvelope;
  #timezone: string;
  #version: number;
  #updatedAt: number;

  private constructor(snapshot: HouseholdSnapshot) {
    this.#assignerSlot = snapshot.assignerSlot;
    this.#balance = snapshot.balance;
    this.#keyFingerprint = snapshot.keyFingerprint;
    this.#encryptedProfile = snapshot.encryptedProfile;
    this.#timezone = snapshot.timezone;
    this.#version = snapshot.version;
    this.#updatedAt = snapshot.updatedAt;
  }

  public static initialize(input: InitializeHouseholdInput): Household {
    const keyFingerprint = assertValidKeyFingerprint(input.keyFingerprint);
    const timezone = validateTimezone(input.timezone);
    return new Household({
      assignerSlot: input.assignerSlot,
      balance: 0,
      keyFingerprint,
      encryptedProfile: input.encryptedProfile,
      timezone,
      version: 1,
      updatedAt: input.nowMs,
    });
  }

  public static rehydrate(snapshot: HouseholdSnapshot): Household {
    return new Household(snapshot);
  }

  public roleFor(slot: PartnerSlot): HouseholdRole {
    return slot === this.#assignerSlot ? "assigner" : "earner";
  }

  public assertAssigner(actor: PartnerSlot): void {
    if (actor !== this.#assignerSlot) {
      throw new DomainError(
        "UNAUTHORIZED_ROLE",
        "Only the current Assigner can perform this action.",
      );
    }
  }

  public updateProfile(
    actor: PartnerSlot,
    encryptedProfile: CipherEnvelope,
    timezone: string | undefined,
    nowMs: number,
  ): void {
    this.assertAssigner(actor);
    this.#encryptedProfile = encryptedProfile;
    if (timezone !== undefined) {
      this.#timezone = validateTimezone(timezone);
    }
    this.#version += 1;
    this.#updatedAt = nowMs;
  }

  public adjustPoints(input: AdjustPointsInput): NewActivityEntry {
    this.assertAssigner(input.actor);
    const amount = validatePositivePointAmount(input.amount);
    const entryId = input.entryId.trim();
    if (entryId.length === 0 || entryId.length > 64) {
      throw new DomainError("INVALID_INPUT", "Activity entry ID must be non-empty.");
    }

    const delta = input.kind === "bonus" ? amount : -amount;
    this.#balance += delta;
    this.#version += 1;
    this.#updatedAt = input.nowMs;

    return {
      id: entryId,
      entryType: input.kind === "bonus" ? "bonus_awarded" : "points_deducted",
      delta,
      balanceAfter: this.#balance,
      actorSlot: input.actor,
      refId: null,
      encryptedMeta: input.encryptedMeta,
      createdAt: input.nowMs,
    };
  }

  public toSnapshot(): HouseholdSnapshot {
    return {
      assignerSlot: this.#assignerSlot,
      balance: this.#balance,
      keyFingerprint: this.#keyFingerprint,
      encryptedProfile: this.#encryptedProfile,
      timezone: this.#timezone,
      version: this.#version,
      updatedAt: this.#updatedAt,
    };
  }
}
