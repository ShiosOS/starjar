import type { CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";

export const MAKEUP_STATUSES = ["open", "pending_signoff", "cleared"] as const;

export type MakeupStatus = (typeof MAKEUP_STATUSES)[number];

export interface MakeupPayload {
  readonly title: string;
  readonly detail: string;
}

export interface MakeupSnapshot {
  readonly id: string;
  readonly ruleId: string | null;
  readonly encryptedPayload: CipherEnvelope;
  readonly pointsRestored: number;
  readonly status: MakeupStatus;
  readonly pendingNoteEnc: CipherEnvelope | null;
  readonly lastFeedbackNoteEnc: CipherEnvelope | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface CreateMakeupInput {
  readonly id: string;
  readonly ruleId: string | null;
  readonly encryptedPayload: CipherEnvelope;
  readonly pointsRestored: number;
  readonly nowMs: number;
}

const MAX_MAKEUP_TITLE = 80;
const MAX_MAKEUP_DETAIL = 280;
const MAX_POINTS_RESTORED = 1_000_000;

export function parseMakeupStatus(value: string): MakeupStatus | null {
  for (const candidate of MAKEUP_STATUSES) {
    if (candidate === value) {
      return candidate;
    }
  }
  return null;
}

export function validateMakeupPayload(payload: MakeupPayload): MakeupPayload {
  const title = payload.title.trim();
  if (title.length === 0) {
    throw new DomainError("INVALID_INPUT", "Make-up title is required.");
  }
  if (title.length > MAX_MAKEUP_TITLE) {
    throw new DomainError(
      "INVALID_INPUT",
      `Make-up title must be ${MAX_MAKEUP_TITLE} characters or fewer.`,
    );
  }
  const detail = payload.detail.trim();
  if (detail.length > MAX_MAKEUP_DETAIL) {
    throw new DomainError(
      "INVALID_INPUT",
      `Make-up details must be ${MAX_MAKEUP_DETAIL} characters or fewer.`,
    );
  }
  return { title, detail };
}

export function validatePointsRestored(amount: number): number {
  if (!Number.isInteger(amount) || amount < 0 || amount > MAX_POINTS_RESTORED) {
    throw new DomainError(
      "INVALID_INPUT",
      `Points restored must be a whole number between 0 and ${MAX_POINTS_RESTORED}.`,
    );
  }
  return amount;
}

export class Makeup {
  readonly #id: string;
  readonly #ruleId: string | null;
  readonly #encryptedPayload: CipherEnvelope;
  readonly #pointsRestored: number;
  #status: MakeupStatus;
  #pendingNoteEnc: CipherEnvelope | null;
  #lastFeedbackNoteEnc: CipherEnvelope | null;
  readonly #createdAt: number;
  #updatedAt: number;

  private constructor(snapshot: MakeupSnapshot) {
    this.#id = snapshot.id;
    this.#ruleId = snapshot.ruleId;
    this.#encryptedPayload = snapshot.encryptedPayload;
    this.#pointsRestored = snapshot.pointsRestored;
    this.#status = snapshot.status;
    this.#pendingNoteEnc = snapshot.pendingNoteEnc;
    this.#lastFeedbackNoteEnc = snapshot.lastFeedbackNoteEnc;
    this.#createdAt = snapshot.createdAt;
    this.#updatedAt = snapshot.updatedAt;
  }

  public static create(input: CreateMakeupInput): Makeup {
    const id = input.id.trim();
    if (id.length === 0 || id.length > 128) {
      throw new DomainError("INVALID_INPUT", "Make-up ID must be between 1 and 128 characters.");
    }
    const ruleId =
      input.ruleId === null ? null : input.ruleId.trim().length > 0 ? input.ruleId.trim() : null;
    return new Makeup({
      id,
      ruleId,
      encryptedPayload: input.encryptedPayload,
      pointsRestored: validatePointsRestored(input.pointsRestored),
      status: "open",
      pendingNoteEnc: null,
      lastFeedbackNoteEnc: null,
      createdAt: input.nowMs,
      updatedAt: input.nowMs,
    });
  }

  public static rehydrate(snapshot: MakeupSnapshot): Makeup {
    return new Makeup(snapshot);
  }

  public get id(): string {
    return this.#id;
  }

  public get status(): MakeupStatus {
    return this.#status;
  }

  public get pointsRestored(): number {
    return this.#pointsRestored;
  }

  public submitDone(input: {
    readonly pendingNoteEnc: CipherEnvelope | null;
    readonly nowMs: number;
  }): void {
    if (this.#status !== "open") {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        "Only an open make-up task can be marked done.",
      );
    }
    this.#status = "pending_signoff";
    this.#pendingNoteEnc = input.pendingNoteEnc;
    this.#lastFeedbackNoteEnc = null;
    this.#updatedAt = input.nowMs;
  }

  public signOff(nowMs: number): void {
    if (this.#status !== "pending_signoff") {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        "Only a submitted make-up task can be signed off.",
      );
    }
    this.#status = "cleared";
    this.#pendingNoteEnc = null;
    this.#lastFeedbackNoteEnc = null;
    this.#updatedAt = nowMs;
  }

  public sendBack(input: {
    readonly feedbackNoteEnc: CipherEnvelope | null;
    readonly nowMs: number;
  }): void {
    if (this.#status !== "pending_signoff") {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        "Only a submitted make-up task can be sent back.",
      );
    }
    this.#status = "open";
    this.#pendingNoteEnc = null;
    this.#lastFeedbackNoteEnc = input.feedbackNoteEnc;
    this.#updatedAt = input.nowMs;
  }

  public toSnapshot(): MakeupSnapshot {
    return {
      id: this.#id,
      ruleId: this.#ruleId,
      encryptedPayload: this.#encryptedPayload,
      pointsRestored: this.#pointsRestored,
      status: this.#status,
      pendingNoteEnc: this.#pendingNoteEnc,
      lastFeedbackNoteEnc: this.#lastFeedbackNoteEnc,
      createdAt: this.#createdAt,
      updatedAt: this.#updatedAt,
    };
  }
}
