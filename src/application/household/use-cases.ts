import { Household, type HouseholdSnapshot } from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import { DomainError } from "../../domain/shared/errors";
import type { HouseholdUnitOfWork } from "./household-repository";

export type HouseholdStateDto =
  | { readonly initialized: false }
  | { readonly initialized: true; readonly household: HouseholdSnapshot };

export interface InitializeHouseholdCommand {
  readonly assignerSlot: PartnerSlot;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
}

export interface UpdateHouseholdProfileCommand {
  readonly actor: PartnerSlot;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone?: string;
}

export function getHouseholdState(uow: HouseholdUnitOfWork): HouseholdStateDto {
  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      return { initialized: false };
    }
    return { initialized: true, household: household.toSnapshot() };
  });
}

export function initializeHousehold(
  uow: HouseholdUnitOfWork,
  command: InitializeHouseholdCommand,
  nowMs: number,
): HouseholdStateDto {
  return uow.run((repo) => {
    if (repo.get() !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household is already initialized.");
    }
    const household = Household.initialize({
      assignerSlot: command.assignerSlot,
      keyFingerprint: command.keyFingerprint,
      encryptedProfile: command.encryptedProfile,
      timezone: command.timezone,
      nowMs,
    });
    repo.save(household);
    return { initialized: true, household: household.toSnapshot() };
  });
}

export function updateHouseholdProfile(
  uow: HouseholdUnitOfWork,
  command: UpdateHouseholdProfileCommand,
  nowMs: number,
): HouseholdStateDto {
  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.updateProfile(command.actor, command.encryptedProfile, command.timezone, nowMs);
    repo.save(household);
    return { initialized: true, household: household.toSnapshot() };
  });
}
