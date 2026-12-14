import type { ActivityEntry } from "../../shared/domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../shared/domain/household/household";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { Quest, type QuestSnapshot } from "../../shared/domain/quests/quest";
import type { RecurrenceSchedule } from "../../shared/domain/quests/recurrence";
import { DomainError } from "../../shared/domain/shared/errors";
import { questActionResponseSchema } from "../../shared/contracts/wire-schemas";
import type { HouseholdUnitOfWork } from "./household-repository";
import { requireInitializedHousehold, runIdempotentCommand } from "./idempotent-command";

export interface CreateQuestCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
}

export interface UpdateQuestCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
}

export interface ArchiveQuestCommand {
  readonly actor: MemberSlot;
  readonly id: string;
}

export interface CompleteQuestCommand {
  readonly actor: MemberSlot;
  readonly questId: string;
  readonly entryId: string;
  readonly submissionId: string;
  readonly encryptedNote: CipherEnvelope | null;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface ApproveQuestCommand {
  readonly actor: MemberSlot;
  readonly questId: string;
  readonly entryId: string;
  readonly encryptedApprovalNote?: CipherEnvelope | null;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface RejectQuestCommand {
  readonly actor: MemberSlot;
  readonly questId: string;
  readonly encryptedRejectionNote: CipherEnvelope | null;
}

export interface QuestListDto {
  readonly quests: readonly QuestSnapshot[];
}

export interface QuestMutationDto {
  readonly quest: QuestSnapshot;
  readonly version: number;
}

export interface QuestActionResult {
  readonly household: HouseholdSnapshot;
  readonly quest: QuestSnapshot;
  readonly entry: ActivityEntry | null;
  readonly replayed: boolean;
}

export function listQuests(
  uow: HouseholdUnitOfWork,
  nowMs: number,
  includeArchived = false,
): QuestListDto {
  return uow.run((repo) => {
    const household = repo.get();
    const snapshot = household?.toSnapshot() ?? null;
    const timezone = snapshot?.timezone ?? "UTC";
    const paused = snapshot !== null && snapshot.pausedAt !== null;
    const quests = repo.listQuests(includeArchived);
    for (const quest of quests) {
      if (quest.syncCycle(nowMs, timezone, paused)) {
        repo.saveQuest(quest);
      }
    }
    return {
      quests: quests.map((quest) => quest.toSnapshot()),
    };
  });
}

export function createQuest(
  uow: HouseholdUnitOfWork,
  command: CreateQuestCommand,
  nowMs: number,
): QuestMutationDto {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    household.assertAssigner(command.actor);
    const questId = command.id.trim();
    if (repo.getQuest(questId) !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "A quest with this ID already exists.");
    }

    const quest = Quest.create({
      id: questId,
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
    const household = requireInitializedHousehold(repo);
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

export function archiveQuest(
  uow: HouseholdUnitOfWork,
  command: ArchiveQuestCommand,
  nowMs: number,
): QuestMutationDto {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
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

export function completeQuest(
  uow: HouseholdUnitOfWork,
  command: CompleteQuestCommand,
  nowMs: number,
): QuestActionResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: questActionResponseSchema,
    execute(repo, household) {
      household.assertEarner(command.actor);

      const quest = repo.getQuest(command.questId);
      if (quest === null) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Quest not found.");
      }

      const householdSnapshot = household.toSnapshot();
      quest.syncCycle(nowMs, householdSnapshot.timezone, householdSnapshot.pausedAt !== null);
      const snapshotBefore = quest.toSnapshot();
      let savedEntry: ActivityEntry | null = null;

      if (snapshotBefore.requiresApproval) {
        quest.submitForApproval({
          submissionId: command.submissionId,
          pendingNoteEnc: command.encryptedNote,
          nowMs,
        });
        household.touchVersion(nowMs);
      } else {
        quest.completeDirect(nowMs);
        const newEntry = household.creditQuestPoints({
          actor: command.actor,
          entryType: "quest_completed",
          points: snapshotBefore.points,
          questId: snapshotBefore.id,
          entryId: command.entryId,
          encryptedMeta: command.encryptedActivityMeta,
          nowMs,
        });
        savedEntry = repo.appendActivity(newEntry);
      }

      repo.saveQuest(quest);
      repo.save(household);

      return {
        household: household.toSnapshot(),
        quest: quest.toSnapshot(),
        entry: savedEntry,
      };
    },
  });
}

export function approveQuest(
  uow: HouseholdUnitOfWork,
  command: ApproveQuestCommand,
  nowMs: number,
): QuestActionResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: questActionResponseSchema,
    execute(repo, household) {
      household.assertAssigner(command.actor);

      const quest = repo.getQuest(command.questId);
      if (quest === null) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Quest not found.");
      }

      const snapshotBefore = quest.toSnapshot();
      quest.approve(nowMs, command.encryptedApprovalNote ?? null);
      const newEntry = household.creditQuestPoints({
        actor: command.actor,
        entryType: "quest_approved",
        points: snapshotBefore.points,
        questId: snapshotBefore.id,
        entryId: command.entryId,
        encryptedMeta: command.encryptedActivityMeta,
        nowMs,
      });
      const savedEntry = repo.appendActivity(newEntry);

      repo.saveQuest(quest);
      repo.save(household);

      return {
        household: household.toSnapshot(),
        quest: quest.toSnapshot(),
        entry: savedEntry,
      };
    },
  });
}

export function rejectQuest(
  uow: HouseholdUnitOfWork,
  command: RejectQuestCommand,
  nowMs: number,
): QuestActionResult {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    household.assertAssigner(command.actor);

    const quest = repo.getQuest(command.questId);
    if (quest === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Quest not found.");
    }

    quest.reject({
      rejectionNoteEnc: command.encryptedRejectionNote,
      nowMs,
    });
    household.touchVersion(nowMs);
    repo.saveQuest(quest);
    repo.save(household);

    return {
      household: household.toSnapshot(),
      quest: quest.toSnapshot(),
      entry: null,
      replayed: false,
    };
  });
}
