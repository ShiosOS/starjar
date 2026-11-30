import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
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

export interface QuestClientPort {
  listQuests(includeArchived?: boolean): Promise<QuestListDto>;
  createQuest(request: CreateQuestRequest): Promise<QuestMutationDto>;
  updateQuest(questId: string, request: UpdateQuestRequest): Promise<QuestMutationDto>;
  archiveQuest(questId: string): Promise<QuestMutationDto>;
}
