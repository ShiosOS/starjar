import { validatePositivePointAmount } from "../activity/activity-entry";
import type { CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";
import {
  computeActiveCycleKey,
  computePreviousCycleKey,
  validateRecurrenceSchedule,
  type RecurrenceSchedule,
} from "./recurrence";

export const QUEST_STATUSES = ["open", "pending_approval", "completed", "archived"] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];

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
  readonly lastApprovalNoteEnc: CipherEnvelope | null;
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
  readonly timezone?: string;
  readonly nowMs: number;
}

export interface SubmitQuestForApprovalInput {
  readonly submissionId: string;
  readonly pendingNoteEnc: CipherEnvelope | null;
  readonly nowMs: number;
}

export interface RejectQuestSubmissionInput {
  readonly rejectionNoteEnc: CipherEnvelope | null;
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
  #currentCycleKey: string;
  #streakCount: number;
  #lastCompletedCycle: string | null;
  #pendingSubmissionId: string | null;
  #pendingNoteEnc: CipherEnvelope | null;
  #lastRejectionNoteEnc: CipherEnvelope | null;
  #lastApprovalNoteEnc: CipherEnvelope | null;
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
    this.#lastApprovalNoteEnc = snapshot.lastApprovalNoteEnc;
    this.#sortOrder = snapshot.sortOrder;
    this.#createdAt = snapshot.createdAt;
    this.#updatedAt = snapshot.updatedAt;
  }

  public static create(input: CreateQuestInput): Quest {
    const id = validateQuestId(input.id);
    const points = validatePositivePointAmount(input.points);
    const recurrence = validateRecurrenceSchedule(input.recurrence);
    const currentCycleKey = computeActiveCycleKey(recurrence, input.nowMs, input.timezone);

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
      lastApprovalNoteEnc: null,
      sortOrder: input.sortOrder,
      createdAt: input.nowMs,
      updatedAt: input.nowMs,
    });
  }

  public static rehydrate(snapshot: QuestSnapshot): Quest {
    return new Quest(snapshot);
  }

  public syncCycle(nowMs: number, timezone: string, paused = false): boolean {
    if (
      paused ||
      this.#status === "archived" ||
      this.#status === "pending_approval" ||
      this.#recurrence.type === "none"
    ) {
      return false;
    }
    const nextCycleKey = computeActiveCycleKey(this.#recurrence, nowMs, timezone);
    if (nextCycleKey <= this.#currentCycleKey) {
      return false;
    }
    const prevCycleKey = computePreviousCycleKey(this.#recurrence, nextCycleKey);
    if (this.#lastCompletedCycle !== prevCycleKey) {
      this.#streakCount = 0;
    }
    this.#advanceCycle(nextCycleKey, nowMs);
    return true;
  }

  public resumeFromPause(pausedAtMs: number, nowMs: number, timezone: string): boolean {
    if (
      this.#status === "archived" ||
      this.#status === "pending_approval" ||
      this.#recurrence.type === "none"
    ) {
      return false;
    }
    const nextCycleKey = computeActiveCycleKey(this.#recurrence, nowMs, timezone);
    if (nextCycleKey <= this.#currentCycleKey) {
      return false;
    }
    const cycleAtPause = computeActiveCycleKey(this.#recurrence, pausedAtMs, timezone);
    const prevAtPause = computePreviousCycleKey(this.#recurrence, cycleAtPause);
    const streakAliveAtPause =
      this.#streakCount > 0 &&
      this.#lastCompletedCycle !== null &&
      (this.#lastCompletedCycle >= cycleAtPause ||
        (prevAtPause !== null && this.#lastCompletedCycle === prevAtPause));

    const prevCycleKey = computePreviousCycleKey(this.#recurrence, nextCycleKey);
    if (streakAliveAtPause) {
      this.#lastCompletedCycle = prevCycleKey;
    } else if (this.#lastCompletedCycle !== prevCycleKey) {
      this.#streakCount = 0;
    }
    this.#advanceCycle(nextCycleKey, nowMs);
    return true;
  }

  #advanceCycle(nextCycleKey: string, nowMs: number): void {
    this.#currentCycleKey = nextCycleKey;
    if (this.#status !== "pending_approval") {
      this.#status = "open";
      this.#pendingSubmissionId = null;
      this.#pendingNoteEnc = null;
      this.#lastRejectionNoteEnc = null;
      this.#lastApprovalNoteEnc = null;
    }
    this.#updatedAt = nowMs;
  }

  public update(input: UpdateQuestInput): void {
    if (this.#status === "archived") {
      throw new DomainError("INVALID_STATE_TRANSITION", "Archived quests cannot be edited.");
    }
    const nextRecurrence = validateRecurrenceSchedule(input.recurrence);
    const recurrenceChanged = JSON.stringify(nextRecurrence) !== JSON.stringify(this.#recurrence);
    this.#points = validatePositivePointAmount(input.points);
    this.#recurrence = nextRecurrence;
    if (recurrenceChanged && input.timezone !== undefined && this.#status !== "pending_approval") {
      const nextCycleKey = computeActiveCycleKey(nextRecurrence, input.nowMs, input.timezone);
      if (this.#status === "completed" && this.#lastCompletedCycle === this.#currentCycleKey) {
        this.#lastCompletedCycle = nextCycleKey;
      }
      this.#currentCycleKey = nextCycleKey;
    }
    this.#encryptedPayload = input.encryptedPayload;
    this.#requiresApproval = input.requiresApproval;
    this.#updatedAt = input.nowMs;
  }

  public completeDirect(nowMs: number): void {
    if (this.#status !== "open") {
      throw new DomainError("INVALID_STATE_TRANSITION", "Only open quests can be completed.");
    }
    if (this.#requiresApproval) {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        "This quest requires Assigner approval before points are credited.",
      );
    }
    this.#lastApprovalNoteEnc = null;
    this.#applyCompletion(nowMs);
  }

  public submitForApproval(input: SubmitQuestForApprovalInput): void {
    if (this.#status !== "open") {
      throw new DomainError("INVALID_STATE_TRANSITION", "Only open quests can be submitted.");
    }
    if (!this.#requiresApproval) {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        "This quest completes immediately and does not require approval.",
      );
    }
    const submissionId = validateQuestId(input.submissionId);
    this.#status = "pending_approval";
    this.#pendingSubmissionId = submissionId;
    this.#pendingNoteEnc = input.pendingNoteEnc;
    this.#lastRejectionNoteEnc = null;
    this.#lastApprovalNoteEnc = null;
    this.#updatedAt = input.nowMs;
  }

  public approve(nowMs: number, approvalNoteEnc: CipherEnvelope | null = null): void {
    if (this.#status !== "pending_approval") {
      throw new DomainError("INVALID_STATE_TRANSITION", "Only pending quests can be approved.");
    }
    this.#lastApprovalNoteEnc = approvalNoteEnc;
    this.#applyCompletion(nowMs);
  }

  public reject(input: RejectQuestSubmissionInput): void {
    if (this.#status !== "pending_approval") {
      throw new DomainError("INVALID_STATE_TRANSITION", "Only pending quests can be sent back.");
    }
    this.#status = "open";
    this.#pendingSubmissionId = null;
    this.#pendingNoteEnc = null;
    this.#lastRejectionNoteEnc = input.rejectionNoteEnc;
    this.#lastApprovalNoteEnc = null;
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
    this.#lastApprovalNoteEnc = null;
    this.#updatedAt = nowMs;
  }

  #applyCompletion(nowMs: number): void {
    const prevCycle = computePreviousCycleKey(this.#recurrence, this.#currentCycleKey);
    if (this.#recurrence.type === "none") {
      this.#streakCount = 1;
    } else if (prevCycle !== null && this.#lastCompletedCycle === prevCycle) {
      this.#streakCount += 1;
    } else {
      this.#streakCount = 1;
    }
    this.#status = "completed";
    this.#lastCompletedCycle = this.#currentCycleKey;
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
      lastApprovalNoteEnc: this.#lastApprovalNoteEnc,
      sortOrder: this.#sortOrder,
      createdAt: this.#createdAt,
      updatedAt: this.#updatedAt,
    };
  }
}
