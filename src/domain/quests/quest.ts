import { validatePositivePointAmount } from "../activity/activity-entry";
import type { CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";
import {
  computeLocalDateKey,
  validateRecurrenceSchedule,
  type RecurrenceSchedule,
} from "./recurrence";

export type QuestStatus = "open" | "pending_approval" | "completed" | "archived";

const QUEST_STATUSES: readonly QuestStatus[] = [
  "open",
  "pending_approval",
  "completed",
  "archived",
];

export function parseQuestStatus(raw: string): QuestStatus | null {
  for (const status of QUEST_STATUSES) {
    if (status === raw) {
      return status;
    }
  }
  return null;
}

export interface QuestPayload {
  readonly title: string;
  readonly description: string;
}

export function validateQuestPayload(payload: QuestPayload): QuestPayload {
  const title = payload.title.trim();
  if (title.length === 0 || title.length > 80) {
    throw new DomainError("INVALID_INPUT", "Quest title must be between 1 and 80 characters.");
  }
  const description = payload.description.trim();
  if (description.length > 500) {
    throw new DomainError("INVALID_INPUT", "Quest description must be 500 characters or fewer.");
  }
  return { title, description };
}

export interface QuestSnapshot {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
  readonly status: QuestStatus;
  readonly currentCycleKey: string;
  readonly streakCount: number;
  readonly lastCompletedCycle: string | null;
  readonly pendingSubmissionId: string | null;
  readonly pendingNoteEnc: CipherEnvelope | null;
  readonly lastRejectionNoteEnc: CipherEnvelope | null;
  readonly sortOrder: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface CreateQuestInput {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
  readonly sortOrder: number;
  readonly timezone: string;
  readonly nowMs: number;
}

export interface UpdateQuestInput {
  readonly encryptedPayload: CipherEnvelope;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
  readonly nowMs: number;
}

function validateQuestId(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new DomainError("INVALID_INPUT", "Quest ID must be between 1 and 64 characters.");
  }
  return trimmed;
}

export class Quest {
  readonly #id: string;
  #encryptedPayload: CipherEnvelope;
  #points: number;
  #requiresApproval: boolean;
  #recurrence: RecurrenceSchedule;
  #status: QuestStatus;
  readonly #currentCycleKey: string;
  readonly #streakCount: number;
  readonly #lastCompletedCycle: string | null;
  #pendingSubmissionId: string | null;
  #pendingNoteEnc: CipherEnvelope | null;
  #lastRejectionNoteEnc: CipherEnvelope | null;
  readonly #sortOrder: number;
  readonly #createdAt: number;
  #updatedAt: number;

  private constructor(snapshot: QuestSnapshot) {
    this.#id = snapshot.id;
    this.#encryptedPayload = snapshot.encryptedPayload;
    this.#points = snapshot.points;
    this.#requiresApproval = snapshot.requiresApproval;
    this.#recurrence = snapshot.recurrence;
    this.#status = snapshot.status;
    this.#currentCycleKey = snapshot.currentCycleKey;
    this.#streakCount = snapshot.streakCount;
    this.#lastCompletedCycle = snapshot.lastCompletedCycle;
    this.#pendingSubmissionId = snapshot.pendingSubmissionId;
    this.#pendingNoteEnc = snapshot.pendingNoteEnc;
    this.#lastRejectionNoteEnc = snapshot.lastRejectionNoteEnc;
    this.#sortOrder = snapshot.sortOrder;
    this.#createdAt = snapshot.createdAt;
    this.#updatedAt = snapshot.updatedAt;
  }

  public static create(input: CreateQuestInput): Quest {
    const id = validateQuestId(input.id);
    const points = validatePositivePointAmount(input.points);
    const recurrence = validateRecurrenceSchedule(input.recurrence);
    const currentCycleKey = computeLocalDateKey(input.nowMs, input.timezone);

    return new Quest({
      id,
      encryptedPayload: input.encryptedPayload,
      points,
      requiresApproval: input.requiresApproval,
      recurrence,
      status: "open",
      currentCycleKey,
      streakCount: 0,
      lastCompletedCycle: null,
      pendingSubmissionId: null,
      pendingNoteEnc: null,
      lastRejectionNoteEnc: null,
      sortOrder: input.sortOrder,
      createdAt: input.nowMs,
      updatedAt: input.nowMs,
    });
  }

  public static rehydrate(snapshot: QuestSnapshot): Quest {
    return new Quest(snapshot);
  }

  public update(input: UpdateQuestInput): void {
    if (this.#status === "archived") {
      throw new DomainError("INVALID_STATE_TRANSITION", "Archived quests cannot be edited.");
    }
    this.#points = validatePositivePointAmount(input.points);
    this.#recurrence = validateRecurrenceSchedule(input.recurrence);
    this.#encryptedPayload = input.encryptedPayload;
    this.#requiresApproval = input.requiresApproval;
    this.#updatedAt = input.nowMs;
  }

  public archive(nowMs: number): void {
    if (this.#status === "archived") {
      throw new DomainError("INVALID_STATE_TRANSITION", "Quest is already archived.");
    }
    this.#status = "archived";
    this.#pendingSubmissionId = null;
    this.#pendingNoteEnc = null;
    this.#lastRejectionNoteEnc = null;
    this.#updatedAt = nowMs;
  }

  public toSnapshot(): QuestSnapshot {
    return {
      id: this.#id,
      encryptedPayload: this.#encryptedPayload,
      points: this.#points,
      requiresApproval: this.#requiresApproval,
      recurrence: this.#recurrence,
      status: this.#status,
      currentCycleKey: this.#currentCycleKey,
      streakCount: this.#streakCount,
      lastCompletedCycle: this.#lastCompletedCycle,
      pendingSubmissionId: this.#pendingSubmissionId,
      pendingNoteEnc: this.#pendingNoteEnc,
      lastRejectionNoteEnc: this.#lastRejectionNoteEnc,
      sortOrder: this.#sortOrder,
      createdAt: this.#createdAt,
      updatedAt: this.#updatedAt,
    };
  }
}
