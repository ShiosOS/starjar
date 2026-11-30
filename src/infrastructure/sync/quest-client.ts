import * as v from "valibot";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  ApproveQuestRequest,
  CompleteQuestRequest,
  CreateQuestRequest,
  QuestActionResponseDto,
  QuestClientPort,
  RejectQuestRequest,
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

const householdSnapshotSchema = v.object({
  assignerSlot: v.picklist(["partner_a", "partner_b"]),
  balance: v.number(),
  keyFingerprint: v.string(),
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.string(),
  version: v.number(),
  updatedAt: v.number(),
});

const activityEntrySchema = v.object({
  seq: v.number(),
  id: v.string(),
  entryType: v.picklist([
    "quest_completed",
    "quest_approved",
    "bonus_awarded",
    "points_deducted",
    "reward_redeemed",
    "reward_refunded",
    "role_swapped",
    "balance_reset",
  ]),
  delta: v.number(),
  balanceAfter: v.number(),
  actorSlot: v.picklist(["partner_a", "partner_b"]),
  refId: v.nullable(v.string()),
  encryptedMeta: v.nullable(cipherEnvelopeSchema),
  createdAt: v.number(),
});

const questListSchema = v.object({
  quests: v.array(questSnapshotSchema),
});

const questMutationSchema = v.object({
  quest: questSnapshotSchema,
  version: v.number(),
});

const questActionSchema = v.object({
  household: householdSnapshotSchema,
  quest: questSnapshotSchema,
  entry: v.nullable(activityEntrySchema),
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

    async completeQuest(
      questId: string,
      request: CompleteQuestRequest,
    ): Promise<QuestActionResponseDto> {
      const response: Response = await rpc.api.quests[":id"].complete.$post(
        { param: { id: questId } },
        {
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": request.idempotencyKey,
          },
          init: {
            body: JSON.stringify({
              entryId: request.entryId,
              submissionId: request.submissionId,
              encryptedNote: request.encryptedNote,
              encryptedActivityMeta: request.encryptedActivityMeta,
            }),
          },
        },
      );
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to complete quest (${response.status}).`),
        );
      }
      return v.parse(questActionSchema, await response.json());
    },

    async approveQuest(
      questId: string,
      request: ApproveQuestRequest,
    ): Promise<QuestActionResponseDto> {
      const response: Response = await rpc.api.quests[":id"].approve.$post(
        { param: { id: questId } },
        {
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": request.idempotencyKey,
          },
          init: {
            body: JSON.stringify({
              entryId: request.entryId,
              encryptedActivityMeta: request.encryptedActivityMeta,
            }),
          },
        },
      );
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to approve quest (${response.status}).`),
        );
      }
      return v.parse(questActionSchema, await response.json());
    },

    async rejectQuest(
      questId: string,
      request: RejectQuestRequest,
    ): Promise<QuestActionResponseDto> {
      const response: Response = await rpc.api.quests[":id"].reject.$post(
        { param: { id: questId } },
        {
          headers: { "Content-Type": "application/json" },
          init: {
            body: JSON.stringify({
              encryptedRejectionNote: request.encryptedRejectionNote,
            }),
          },
        },
      );
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to send back quest (${response.status}).`),
        );
      }
      return v.parse(questActionSchema, await response.json());
    },
  };
}
