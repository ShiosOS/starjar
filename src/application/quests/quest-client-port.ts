import type { ActivityEntry } from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../domain/household/household";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import type { QuestSnapshot } from "../../domain/quests/quest";
import type { RecurrenceSchedule } from "../../domain/quests/recurrence";
import type { QuestListDto, QuestMutationDto } from "./use-cases";

export interface CreateQuestRequest {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
}

export interface UpdateQuestRequest {
  readonly encryptedPayload: CipherEnvelope;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
}

export interface CompleteQuestRequest {
  readonly entryId: string;
  readonly submissionId: string;
  readonly encryptedNote: CipherEnvelope | null;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface ApproveQuestRequest {
  readonly entryId: string;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface RejectQuestRequest {
  readonly encryptedRejectionNote: CipherEnvelope | null;
}

export interface QuestActionResponseDto {
  readonly household: HouseholdSnapshot;
  readonly quest: QuestSnapshot;
  readonly entry: ActivityEntry | null;
}

export interface QuestClientPort {
  listQuests(includeArchived?: boolean): Promise<QuestListDto>;
  createQuest(request: CreateQuestRequest): Promise<QuestMutationDto>;
  updateQuest(questId: string, request: UpdateQuestRequest): Promise<QuestMutationDto>;
  archiveQuest(questId: string): Promise<QuestMutationDto>;
  completeQuest(questId: string, request: CompleteQuestRequest): Promise<QuestActionResponseDto>;
  approveQuest(questId: string, request: ApproveQuestRequest): Promise<QuestActionResponseDto>;
  rejectQuest(questId: string, request: RejectQuestRequest): Promise<QuestActionResponseDto>;
}
