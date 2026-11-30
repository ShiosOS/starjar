import * as v from "valibot";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  CreateQuestRequest,
  QuestClientPort,
  UpdateQuestRequest,
} from "../../application/quests/quest-client-port";
import type { QuestListDto, QuestMutationDto } from "../../application/quests/use-cases";
import type { RecurrenceSchedule, WeekdayNumber } from "../../domain/quests/recurrence";
import { createApiRpcClient, readApiErrorMessage } from "./api-client";

const cipherEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.string(),
  ct: v.string(),
});

const weekdayNumberSchema = v.picklist<readonly WeekdayNumber[]>([0, 1, 2, 3, 4, 5, 6]);

const recurrenceScheduleSchema: v.GenericSchema<RecurrenceSchedule> = v.variant("type", [
  v.object({ type: v.literal("none") }),
  v.object({ type: v.literal("daily") }),
  v.object({ type: v.literal("weekdays"), days: v.array(weekdayNumberSchema) }),
  v.object({ type: v.literal("weekly"), dayOfWeek: weekdayNumberSchema }),
  v.object({ type: v.literal("interval"), everyDays: v.number(), anchorDate: v.string() }),
]);

const questSnapshotSchema = v.object({
  id: v.string(),
  encryptedPayload: cipherEnvelopeSchema,
  points: v.number(),
  requiresApproval: v.boolean(),
  recurrence: recurrenceScheduleSchema,
  status: v.picklist(["open", "pending_approval", "completed", "archived"]),
  currentCycleKey: v.string(),
  streakCount: v.number(),
  lastCompletedCycle: v.nullable(v.string()),
  pendingSubmissionId: v.nullable(v.string()),
  pendingNoteEnc: v.nullable(cipherEnvelopeSchema),
  lastRejectionNoteEnc: v.nullable(cipherEnvelopeSchema),
  sortOrder: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

const questListSchema = v.object({
  quests: v.array(questSnapshotSchema),
});

const questMutationSchema = v.object({
  quest: questSnapshotSchema,
  version: v.number(),
});

export function createHttpQuestClient(authClient: AuthSessionClientPort): QuestClientPort {
  const rpc = createApiRpcClient(() => authClient.getDevPartnerOverride());

  return {
    async listQuests(includeArchived = false): Promise<QuestListDto> {
      const query = includeArchived ? "?includeArchived=true" : "";
      const response = await fetch(`/api/quests${query}`, {
        headers: {
          Accept: "application/json",
          "X-Dev-Partner": authClient.getDevPartnerOverride(),
        },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to load quests (${response.status}).`),
        );
      }
      return v.parse(questListSchema, await response.json());
    },

    async createQuest(request: CreateQuestRequest): Promise<QuestMutationDto> {
      const response: Response = await rpc.api.quests.$post(undefined, {
        headers: { "Content-Type": "application/json" },
        init: { body: JSON.stringify(request) },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to create quest (${response.status}).`),
        );
      }
      return v.parse(questMutationSchema, await response.json());
    },

    async updateQuest(questId: string, request: UpdateQuestRequest): Promise<QuestMutationDto> {
      const response: Response = await rpc.api.quests[":id"].$patch(
        { param: { id: questId } },
        {
          headers: { "Content-Type": "application/json" },
          init: { body: JSON.stringify(request) },
        },
      );
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to update quest (${response.status}).`),
        );
      }
      return v.parse(questMutationSchema, await response.json());
    },

    async archiveQuest(questId: string): Promise<QuestMutationDto> {
      const response: Response = await rpc.api.quests[":id"].archive.$post({
        param: { id: questId },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to archive quest (${response.status}).`),
        );
      }
      return v.parse(questMutationSchema, await response.json());
    },
  };
}
