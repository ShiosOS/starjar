import { makeupActionResponseSchema } from "../../shared/contracts/wire-schemas";
import type { ActivityEntry } from "../../shared/domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../shared/domain/household/household";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import { Makeup, type MakeupSnapshot } from "../../shared/domain/makeups/makeup";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../shared/domain/shared/errors";
import type { HouseholdUnitOfWork } from "./household-repository";
import { requireInitializedHousehold, runIdempotentCommand } from "./idempotent-command";

export interface CreateMakeupCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly ruleId: string | null;
  readonly encryptedPayload: CipherEnvelope;
  readonly pointsRestored: number;
}

export interface SubmitMakeupDoneCommand {
  readonly actor: MemberSlot;
  readonly makeupId: string;
  readonly encryptedNote: CipherEnvelope | null;
}

export interface SignOffMakeupCommand {
  readonly actor: MemberSlot;
  readonly makeupId: string;
  readonly entryId: string;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface SendBackMakeupCommand {
  readonly actor: MemberSlot;
  readonly makeupId: string;
  readonly encryptedFeedbackNote: CipherEnvelope | null;
}

export interface MakeupListDto {
  readonly makeups: readonly MakeupSnapshot[];
}

export interface MakeupMutationDto {
  readonly makeup: MakeupSnapshot;
  readonly version: number;
}

export interface MakeupActionResult {
  readonly household: HouseholdSnapshot;
  readonly makeup: MakeupSnapshot;
  readonly entry: ActivityEntry | null;
  readonly replayed: boolean;
}

export function listMakeups(uow: HouseholdUnitOfWork, includeCleared = false): MakeupListDto {
  return uow.run((repo) => ({
    makeups: repo.listMakeups(includeCleared).map((makeup) => makeup.toSnapshot()),
  }));
}

export function createMakeup(
  uow: HouseholdUnitOfWork,
  command: CreateMakeupCommand,
  nowMs: number,
): MakeupMutationDto {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    household.assertAssigner(command.actor);
    const makeupId = command.id.trim();
    if (repo.getMakeup(makeupId) !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "A make-up with this ID already exists.");
    }

    const makeup = Makeup.create({
      id: makeupId,
      ruleId: command.ruleId,
      encryptedPayload: command.encryptedPayload,
      pointsRestored: command.pointsRestored,
      nowMs,
    });
    repo.saveMakeup(makeup);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      makeup: makeup.toSnapshot(),
      version: household.toSnapshot().version,
    };
  });
}

export function submitMakeupDone(
  uow: HouseholdUnitOfWork,
  command: SubmitMakeupDoneCommand,
  nowMs: number,
): MakeupActionResult {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    household.assertEarner(command.actor);
    const makeup = repo.getMakeup(command.makeupId);
    if (makeup === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Make-up task not found.");
    }

    makeup.submitDone({
      pendingNoteEnc: command.encryptedNote,
      nowMs,
    });
    repo.saveMakeup(makeup);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      household: household.toSnapshot(),
      makeup: makeup.toSnapshot(),
      entry: null,
      replayed: false,
    };
  });
}

export function signOffMakeup(
  uow: HouseholdUnitOfWork,
  command: SignOffMakeupCommand,
  nowMs: number,
): MakeupActionResult {
  return runIdempotentCommand(uow, {
    actor: command.actor,
    idempotencyKey: command.idempotencyKey,
    nowMs,
    schema: makeupActionResponseSchema,
    execute(repo, household) {
      household.assertAssigner(command.actor);
      const makeup = repo.getMakeup(command.makeupId);
      if (makeup === null) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Make-up task not found.");
      }

      makeup.signOff(nowMs);
      const newEntry = household.recordMakeupCleared({
        actor: command.actor,
        pointsRestored: makeup.pointsRestored,
        makeupId: makeup.id,
        entryId: command.entryId,
        encryptedMeta: command.encryptedActivityMeta,
        nowMs,
      });
      repo.saveMakeup(makeup);
      repo.save(household);
      const entry = repo.appendActivity(newEntry);

      return {
        household: household.toSnapshot(),
        makeup: makeup.toSnapshot(),
        entry,
      };
    },
  });
}

export function sendBackMakeup(
  uow: HouseholdUnitOfWork,
  command: SendBackMakeupCommand,
  nowMs: number,
): MakeupActionResult {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    household.assertAssigner(command.actor);
    const makeup = repo.getMakeup(command.makeupId);
    if (makeup === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Make-up task not found.");
    }

    makeup.sendBack({
      feedbackNoteEnc: command.encryptedFeedbackNote,
      nowMs,
    });
    repo.saveMakeup(makeup);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      household: household.toSnapshot(),
      makeup: makeup.toSnapshot(),
      entry: null,
      replayed: false,
    };
  });
}
