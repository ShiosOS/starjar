import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import { Quest, type QuestSnapshot } from "../../domain/quests/quest";
import type { RecurrenceSchedule } from "../../domain/quests/recurrence";
import { DomainError } from "../../domain/shared/errors";
import type { HouseholdUnitOfWork } from "../household/household-repository";

export interface CreateQuestCommand {
  readonly actor: PartnerSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
}

export interface UpdateQuestCommand {
  readonly actor: PartnerSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
}

export interface ArchiveQuestCommand {
  readonly actor: PartnerSlot;
  readonly id: string;
}

export interface QuestListDto {
  readonly quests: readonly QuestSnapshot[];
}

export interface QuestMutationDto {
  readonly quest: QuestSnapshot;
  readonly version: number;
}

export function listQuests(uow: HouseholdUnitOfWork, includeArchived = false): QuestListDto {
  return uow.run((repo) => ({
    quests: repo.listQuests(includeArchived).map((quest) => quest.toSnapshot()),
  }));
}

export function createQuest(
  uow: HouseholdUnitOfWork,
  command: CreateQuestCommand,
  nowMs: number,
): QuestMutationDto {
  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertAssigner(command.actor);
    if (repo.getQuest(command.id) !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "A quest with this ID already exists.");
    }

    const quest = Quest.create({
      id: command.id,
      encryptedPayload: command.encryptedPayload,
      points: command.points,
      requiresApproval: command.requiresApproval,
      recurrence: command.recurrence,
      sortOrder: repo.nextQuestSortOrder(),
      timezone: household.toSnapshot().timezone,
      nowMs,
    });
    repo.saveQuest(quest);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      quest: quest.toSnapshot(),
      version: household.toSnapshot().version,
    };
  });
}

export function updateQuest(
  uow: HouseholdUnitOfWork,
  command: UpdateQuestCommand,
  nowMs: number,
): QuestMutationDto {
  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertAssigner(command.actor);

    const quest = repo.getQuest(command.id);
    if (quest === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Quest not found.");
    }

    quest.update({
      encryptedPayload: command.encryptedPayload,
      points: command.points,
      requiresApproval: command.requiresApproval,
      recurrence: command.recurrence,
      nowMs,
    });
    repo.saveQuest(quest);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      quest: quest.toSnapshot(),
      version: household.toSnapshot().version,
    };
  });
}

export function archiveQuest(
  uow: HouseholdUnitOfWork,
  command: ArchiveQuestCommand,
  nowMs: number,
): QuestMutationDto {
  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertAssigner(command.actor);

    const quest = repo.getQuest(command.id);
    if (quest === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Quest not found.");
    }

    quest.archive(nowMs);
    repo.saveQuest(quest);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      quest: quest.toSnapshot(),
      version: household.toSnapshot().version,
    };
  });
}
