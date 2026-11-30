import type { ActivityEntry } from "../../shared/domain/activity/activity-entry";
import {
  Household,
  type HouseholdSnapshot,
  type RoleSwapBalanceMode,
} from "../../shared/domain/household/household";
import type { PartnerSlot } from "../../shared/domain/household/partner-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../shared/domain/shared/errors";
import { swapRolesResponseSchema } from "../../shared/contracts/wire-schemas";
import type { HouseholdUnitOfWork } from "./household-repository";
import { requireInitializedHousehold, runIdempotentCommand } from "./idempotent-command";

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

export interface SwapRolesCommand {
  readonly actor: PartnerSlot;
  readonly balanceMode: RoleSwapBalanceMode;
  readonly resetEntryId: string;
  readonly swapEntryId: string;
  readonly idempotencyKey: string;
}

export interface SwapRolesResult {
  readonly household: HouseholdSnapshot;
  readonly entries: readonly ActivityEntry[];
  readonly replayed: boolean;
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
    const household = requireInitializedHousehold(repo);
    household.updateProfile(command.actor, command.encryptedProfile, command.timezone, nowMs);
    repo.save(household);
    return { initialized: true, household: household.toSnapshot() };
  });
}

export function swapRoles(
  uow: HouseholdUnitOfWork,
  command: SwapRolesCommand,
  nowMs: number,
): SwapRolesResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: swapRolesResponseSchema,
    execute(repo, household) {
      const newEntries = household.swapRoles({
        actor: command.actor,
        balanceMode: command.balanceMode,
        resetEntryId: command.resetEntryId,
        swapEntryId: command.swapEntryId,
        nowMs,
      });
      repo.save(household);
      const savedEntries = newEntries.map((entry) => repo.appendActivity(entry));
      return {
        household: household.toSnapshot(),
        entries: savedEntries,
      };
    },
  });
}
