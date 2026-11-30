import type { ActivityEntry } from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import { Quest, type QuestSnapshot } from "../../domain/quests/quest";
import type { RecurrenceSchedule } from "../../domain/quests/recurrence";
import { DomainError } from "../../domain/shared/errors";
import type { HouseholdUnitOfWork } from "../household/household-repository";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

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

export interface CompleteQuestCommand {
  readonly actor: PartnerSlot;
  readonly questId: string;
  readonly entryId: string;
  readonly submissionId: string;
  readonly encryptedNote: CipherEnvelope | null;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface ApproveQuestCommand {
  readonly actor: PartnerSlot;
  readonly questId: string;
  readonly entryId: string;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface RejectQuestCommand {
  readonly actor: PartnerSlot;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCipherEnvelope(value: unknown): value is CipherEnvelope {
  return (
    isRecord(value) &&
    value["v"] === 1 &&
    typeof value["iv"] === "string" &&
    typeof value["ct"] === "string"
  );
}

function isHouseholdSnapshot(value: unknown): value is HouseholdSnapshot {
  return (
    isRecord(value) &&
    (value["assignerSlot"] === "partner_a" || value["assignerSlot"] === "partner_b") &&
    typeof value["balance"] === "number" &&
    typeof value["keyFingerprint"] === "string" &&
    isCipherEnvelope(value["encryptedProfile"]) &&
    typeof value["timezone"] === "string" &&
    typeof value["version"] === "number" &&
    typeof value["updatedAt"] === "number"
  );
}

function isActivityEntry(value: unknown): value is ActivityEntry {
  return (
    isRecord(value) &&
    typeof value["seq"] === "number" &&
    typeof value["id"] === "string" &&
    typeof value["entryType"] === "string" &&
    typeof value["delta"] === "number" &&
    typeof value["balanceAfter"] === "number" &&
    (value["actorSlot"] === "partner_a" || value["actorSlot"] === "partner_b") &&
    (value["refId"] === null || typeof value["refId"] === "string") &&
    (value["encryptedMeta"] === null || isCipherEnvelope(value["encryptedMeta"])) &&
    typeof value["createdAt"] === "number"
  );
}

function isQuestSnapshot(value: unknown): value is QuestSnapshot {
  return (
    isRecord(value) &&
    typeof value["id"] === "string" &&
    isCipherEnvelope(value["encryptedPayload"]) &&
    typeof value["points"] === "number" &&
    typeof value["requiresApproval"] === "boolean" &&
    isRecord(value["recurrence"]) &&
    typeof value["status"] === "string" &&
    typeof value["currentCycleKey"] === "string" &&
    typeof value["streakCount"] === "number" &&
    typeof value["sortOrder"] === "number" &&
    typeof value["createdAt"] === "number" &&
    typeof value["updatedAt"] === "number"
  );
}

function parseCachedActionPayload(json: string): {
  readonly household: HouseholdSnapshot;
  readonly quest: QuestSnapshot;
  readonly entry: ActivityEntry | null;
} | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (
      !isRecord(parsed) ||
      !isHouseholdSnapshot(parsed["household"]) ||
      !isQuestSnapshot(parsed["quest"])
    ) {
      return null;
    }
    const rawEntry = parsed["entry"];
    if (rawEntry !== null && !isActivityEntry(rawEntry)) {
      return null;
    }
    return {
      household: parsed["household"],
      quest: parsed["quest"],
      entry: rawEntry,
    };
  } catch {
    return null;
  }
}

export function listQuests(
  uow: HouseholdUnitOfWork,
  nowMs: number,
  includeArchived = false,
): QuestListDto {
  return uow.run((repo) => {
    const household = repo.get();
    const timezone = household?.toSnapshot().timezone ?? "UTC";
    const quests = repo.listQuests(includeArchived);
    for (const quest of quests) {
      if (quest.syncCycle(nowMs, timezone)) {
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

export function completeQuest(
  uow: HouseholdUnitOfWork,
  command: CompleteQuestCommand,
  nowMs: number,
): QuestActionResult {
  const idempotencyKey = command.idempotencyKey.trim();
  if (idempotencyKey.length === 0 || idempotencyKey.length > 128) {
    throw new DomainError("INVALID_INPUT", "Idempotency-Key header is required.");
  }

  return uow.run((repo) => {
    repo.pruneIdempotencyKeys(nowMs - IDEMPOTENCY_TTL_MS);

    const existing = repo.getIdempotentResult(idempotencyKey, command.actor);
    if (existing !== null) {
      const cached = parseCachedActionPayload(existing.responseJson);
      if (cached !== null) {
        return { ...cached, replayed: true };
      }
    }

    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertEarner(command.actor);

    const quest = repo.getQuest(command.questId);
    if (quest === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Quest not found.");
    }

    quest.syncCycle(nowMs, household.toSnapshot().timezone);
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
    const householdSnap = household.toSnapshot();
    const questSnap = quest.toSnapshot();

    repo.saveIdempotentResult(
      idempotencyKey,
      command.actor,
      200,
      JSON.stringify({ household: householdSnap, quest: questSnap, entry: savedEntry }),
      nowMs,
    );

    return {
      household: householdSnap,
      quest: questSnap,
      entry: savedEntry,
      replayed: false,
    };
  });
}

export function approveQuest(
  uow: HouseholdUnitOfWork,
  command: ApproveQuestCommand,
  nowMs: number,
): QuestActionResult {
  const idempotencyKey = command.idempotencyKey.trim();
  if (idempotencyKey.length === 0 || idempotencyKey.length > 128) {
    throw new DomainError("INVALID_INPUT", "Idempotency-Key header is required.");
  }

  return uow.run((repo) => {
    repo.pruneIdempotencyKeys(nowMs - IDEMPOTENCY_TTL_MS);

    const existing = repo.getIdempotentResult(idempotencyKey, command.actor);
    if (existing !== null) {
      const cached = parseCachedActionPayload(existing.responseJson);
      if (cached !== null) {
        return { ...cached, replayed: true };
      }
    }

    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertAssigner(command.actor);

    const quest = repo.getQuest(command.questId);
    if (quest === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Quest not found.");
    }

    const snapshotBefore = quest.toSnapshot();
    quest.approve(nowMs);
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
    const householdSnap = household.toSnapshot();
    const questSnap = quest.toSnapshot();

    repo.saveIdempotentResult(
      idempotencyKey,
      command.actor,
      200,
      JSON.stringify({ household: householdSnap, quest: questSnap, entry: savedEntry }),
      nowMs,
    );

    return {
      household: householdSnap,
      quest: questSnap,
      entry: savedEntry,
      replayed: false,
    };
  });
}

export function rejectQuest(
  uow: HouseholdUnitOfWork,
  command: RejectQuestCommand,
  nowMs: number,
): QuestActionResult {
  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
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
