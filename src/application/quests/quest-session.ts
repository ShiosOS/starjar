import {
  validateOptionalNote,
  validatePositivePointAmount,
} from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../domain/household/household";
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
import { activityMetaAad } from "../activity/activity-session";
import type { CipherPort } from "../privacy/crypto-port";
import type { QuestClientPort } from "./quest-client-port";

export interface DecryptedQuestItem {
  readonly quest: QuestSnapshot;
  readonly payload: QuestPayload;
  readonly pendingNote: string | null;
  readonly rejectionNote: string | null;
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
  completeQuest(
    rawKey: Uint8Array,
    item: DecryptedQuestItem,
    note: string,
  ): Promise<{ readonly household: HouseholdSnapshot }>;
  approveQuest(
    rawKey: Uint8Array,
    item: DecryptedQuestItem,
  ): Promise<{ readonly household: HouseholdSnapshot }>;
  rejectQuest(
    rawKey: Uint8Array,
    questId: string,
    note: string,
  ): Promise<{ readonly household: HouseholdSnapshot }>;
}

export function questPayloadAad(questId: string): AadContext {
  return { entity: "quest", id: questId, field: "payload" };
}

export function questPendingNoteAad(questId: string): AadContext {
  return { entity: "quest", id: questId, field: "pending_note" };
}

export function questRejectionNoteAad(questId: string): AadContext {
  return { entity: "quest", id: questId, field: "rejection_note" };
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

function extractNote(raw: unknown): string | null {
  if (!isRecord(raw)) {
    return null;
  }
  const value = raw["note"];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function formatActivityQuestNote(questTitle: string, note: string | null): string {
  return note === null ? questTitle : `${questTitle} — ${note}`;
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

        let pendingNote: string | null = null;
        if (quest.pendingNoteEnc !== null) {
          try {
            pendingNote = extractNote(
              await cipher.decryptJson(rawKey, questPendingNoteAad(quest.id), quest.pendingNoteEnc),
            );
          } catch {
            pendingNote = null;
          }
        }

        let rejectionNote: string | null = null;
        if (quest.lastRejectionNoteEnc !== null) {
          try {
            rejectionNote = extractNote(
              await cipher.decryptJson(
                rawKey,
                questRejectionNoteAad(quest.id),
                quest.lastRejectionNoteEnc,
              ),
            );
          } catch {
            rejectionNote = null;
          }
        }

        items.push({ quest, payload, pendingNote, rejectionNote });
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
        item: { quest: result.quest, payload, pendingNote: null, rejectionNote: null },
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
        item: { quest: result.quest, payload, pendingNote: null, rejectionNote: null },
        version: result.version,
      };
    },

    async archiveQuest(questId: string): Promise<{ readonly version: number }> {
      const result = await questClient.archiveQuest(questId);
      return { version: result.version };
    },

    async completeQuest(
      rawKey: Uint8Array,
      item: DecryptedQuestItem,
      note: string,
    ): Promise<{ readonly household: HouseholdSnapshot }> {
      const cleanNote = validateOptionalNote(note);
      const entryId = createId();
      const submissionId = createId();
      const idempotencyKey = createId();

      const encryptedNote =
        cleanNote === null
          ? null
          : await cipher.encryptJson(rawKey, questPendingNoteAad(item.quest.id), {
              note: cleanNote,
            });
      const encryptedActivityMeta = await cipher.encryptJson(rawKey, activityMetaAad(entryId), {
        note: formatActivityQuestNote(item.payload.title, cleanNote),
      });

      const response = await questClient.completeQuest(item.quest.id, {
        entryId,
        submissionId,
        encryptedNote,
        encryptedActivityMeta,
        idempotencyKey,
      });

      return { household: response.household };
    },

    async approveQuest(
      rawKey: Uint8Array,
      item: DecryptedQuestItem,
    ): Promise<{ readonly household: HouseholdSnapshot }> {
      const entryId = createId();
      const idempotencyKey = createId();
      const encryptedActivityMeta = await cipher.encryptJson(rawKey, activityMetaAad(entryId), {
        note: formatActivityQuestNote(item.payload.title, item.pendingNote),
      });

      const response = await questClient.approveQuest(item.quest.id, {
        entryId,
        encryptedActivityMeta,
        idempotencyKey,
      });

      return { household: response.household };
    },

    async rejectQuest(
      rawKey: Uint8Array,
      questId: string,
      note: string,
    ): Promise<{ readonly household: HouseholdSnapshot }> {
      const cleanNote = validateOptionalNote(note);
      const encryptedRejectionNote =
        cleanNote === null
          ? null
          : await cipher.encryptJson(rawKey, questRejectionNoteAad(questId), { note: cleanNote });

      const response = await questClient.rejectQuest(questId, {
        encryptedRejectionNote,
      });

      return { household: response.household };
    },
  };
}
