import { validatePositivePointAmount } from "../../domain/activity/activity-entry";
import type { AadContext } from "../../domain/privacy/cipher-envelope";
import {
  validateQuestPayload,
  type QuestPayload,
  type QuestSnapshot,
} from "../../domain/quests/quest";
import {
  validateRecurrenceSchedule,
  type RecurrenceSchedule,
} from "../../domain/quests/recurrence";
import type { CipherPort } from "../privacy/crypto-port";
import type { QuestClientPort } from "./quest-client-port";

export interface DecryptedQuestItem {
  readonly quest: QuestSnapshot;
  readonly payload: QuestPayload;
}

export interface QuestDraftInput {
  readonly title: string;
  readonly description: string;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
}

export interface QuestSessionService {
  listQuests(rawKey: Uint8Array, includeArchived?: boolean): Promise<readonly DecryptedQuestItem[]>;
  createQuest(
    rawKey: Uint8Array,
    input: QuestDraftInput,
  ): Promise<{ readonly item: DecryptedQuestItem; readonly version: number }>;
  updateQuest(
    rawKey: Uint8Array,
    questId: string,
    input: QuestDraftInput,
  ): Promise<{ readonly item: DecryptedQuestItem; readonly version: number }>;
  archiveQuest(questId: string): Promise<{ readonly version: number }>;
}

export function questPayloadAad(questId: string): AadContext {
  return { entity: "quest", id: questId, field: "payload" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseDecryptedQuestPayload(raw: unknown): QuestPayload {
  if (!isRecord(raw)) {
    return { title: "Encrypted Quest", description: "" };
  }
  const title = raw["title"];
  const description = raw["description"];
  if (typeof title !== "string" || title.trim().length === 0) {
    return { title: "Encrypted Quest", description: "" };
  }
  return {
    title,
    description: typeof description === "string" ? description : "",
  };
}

export function createQuestSessionService(deps: {
  readonly questClient: QuestClientPort;
  readonly cipher: CipherPort;
  readonly createId: () => string;
}): QuestSessionService {
  const { questClient, cipher, createId } = deps;

  return {
    async listQuests(
      rawKey: Uint8Array,
      includeArchived = false,
    ): Promise<readonly DecryptedQuestItem[]> {
      const response = await questClient.listQuests(includeArchived);
      const items: DecryptedQuestItem[] = [];
      for (const quest of response.quests) {
        let payload: QuestPayload;
        try {
          const decrypted = await cipher.decryptJson(
            rawKey,
            questPayloadAad(quest.id),
            quest.encryptedPayload,
          );
          payload = parseDecryptedQuestPayload(decrypted);
        } catch {
          payload = { title: "Unable to decrypt quest", description: "" };
        }
        items.push({ quest, payload });
      }
      return items;
    },

    async createQuest(
      rawKey: Uint8Array,
      input: QuestDraftInput,
    ): Promise<{ readonly item: DecryptedQuestItem; readonly version: number }> {
      const payload = validateQuestPayload({
        title: input.title,
        description: input.description,
      });
      const points = validatePositivePointAmount(input.points);
      const recurrence = validateRecurrenceSchedule(input.recurrence);
      const id = createId();
      const encryptedPayload = await cipher.encryptJson(rawKey, questPayloadAad(id), payload);

      const result = await questClient.createQuest({
        id,
        encryptedPayload,
        points,
        requiresApproval: input.requiresApproval,
        recurrence,
      });

      return {
        item: { quest: result.quest, payload },
        version: result.version,
      };
    },

    async updateQuest(
      rawKey: Uint8Array,
      questId: string,
      input: QuestDraftInput,
    ): Promise<{ readonly item: DecryptedQuestItem; readonly version: number }> {
      const payload = validateQuestPayload({
        title: input.title,
        description: input.description,
      });
      const points = validatePositivePointAmount(input.points);
      const recurrence = validateRecurrenceSchedule(input.recurrence);
      const encryptedPayload = await cipher.encryptJson(rawKey, questPayloadAad(questId), payload);

      const result = await questClient.updateQuest(questId, {
        encryptedPayload,
        points,
        requiresApproval: input.requiresApproval,
        recurrence,
      });

      return {
        item: { quest: result.quest, payload },
        version: result.version,
      };
    },

    async archiveQuest(questId: string): Promise<{ readonly version: number }> {
      const result = await questClient.archiveQuest(questId);
      return { version: result.version };
    },
  };
}
