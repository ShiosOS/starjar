import { describe, expect, it } from "vitest";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { Quest, validateQuestPayload } from "../../../src/shared/domain/quests/quest";
import {
  computeLocalDateKey,
  formatRecurrenceSummary,
  validateRecurrenceSchedule,
} from "../../../src/shared/domain/quests/recurrence";
import { DomainError } from "../../../src/shared/domain/shared/errors";

const SAMPLE_PAYLOAD: CipherEnvelope = {
  v: 1,
  iv: "cXVlc3RfaXZfMTIzNA",
  ct: "ZW5jcnlwdGVkX3F1ZXN0X3BheWxvYWQ",
};

const UPDATED_PAYLOAD: CipherEnvelope = {
  v: 1,
  iv: "dXBkYXRlZF9pdl8xMg",
  ct: "ZW5jcnlwdGVkX3VwZGF0ZWRfcGF5bG9hZA",
};

describe("Quest domain aggregate & RecurrenceSchedule", () => {
  it("validates recurrence schedules (none, daily, weekdays, weekly, interval) and formats summaries", () => {
    expect(formatRecurrenceSummary(validateRecurrenceSchedule({ type: "none" }))).toBe("One-off");
    expect(formatRecurrenceSummary(validateRecurrenceSchedule({ type: "daily" }))).toBe("Daily");

    const weekdays = validateRecurrenceSchedule({ type: "weekdays", days: [5, 1, 3, 1] });
    expect(weekdays).toEqual({ type: "weekdays", days: [1, 3, 5] });
    expect(formatRecurrenceSummary(weekdays)).toBe("Mon, Wed, Fri");

    const weekly = validateRecurrenceSchedule({ type: "weekly", dayOfWeek: 0 });
    expect(formatRecurrenceSummary(weekly)).toBe("Weekly · Sun");

    const interval = validateRecurrenceSchedule({
      type: "interval",
      everyDays: 3,
      anchorDate: "2026-11-30",
    });
    expect(formatRecurrenceSummary(interval)).toBe("Every 3 days");

    expect(() => validateRecurrenceSchedule({ type: "weekdays", days: [] })).toThrow(DomainError);
    expect(() =>
      validateRecurrenceSchedule({ type: "interval", everyDays: 1, anchorDate: "2026-11-30" }),
    ).toThrow(DomainError);
    expect(() =>
      validateRecurrenceSchedule({ type: "interval", everyDays: 3, anchorDate: "invalid" }),
    ).toThrow(DomainError);
  });

  it("creates, updates, and archives a quest while rejecting non-positive points and archived edits", () => {
    const quest = Quest.create({
      id: "quest-1",
      encryptedPayload: SAMPLE_PAYLOAD,
      points: 15,
      requiresApproval: true,
      recurrence: { type: "daily" },
      sortOrder: 1,
      timezone: "America/Los_Angeles",
      nowMs: Date.UTC(2026, 10, 30, 18, 0, 0),
    });

    const created = quest.toSnapshot();
    expect(created.status).toBe("open");
    expect(created.points).toBe(15);
    expect(created.requiresApproval).toBe(true);
    expect(created.currentCycleKey).toBe(
      computeLocalDateKey(Date.UTC(2026, 10, 30, 18, 0, 0), "America/Los_Angeles"),
    );
    expect(created.streakCount).toBe(0);

    expect(() =>
      Quest.create({
        id: "quest-zero",
        encryptedPayload: SAMPLE_PAYLOAD,
        points: 0,
        requiresApproval: false,
        recurrence: { type: "none" },
        sortOrder: 2,
        timezone: "UTC",
        nowMs: 1000,
      }),
    ).toThrow(DomainError);

    expect(() =>
      Quest.create({
        id: "quest-neg",
        encryptedPayload: SAMPLE_PAYLOAD,
        points: -5,
        requiresApproval: false,
        recurrence: { type: "none" },
        sortOrder: 2,
        timezone: "UTC",
        nowMs: 1000,
      }),
    ).toThrow(DomainError);

    quest.update({
      encryptedPayload: UPDATED_PAYLOAD,
      points: 25,
      requiresApproval: false,
      recurrence: { type: "weekdays", days: [1, 3, 5] },
      nowMs: 5000,
    });
    expect(quest.toSnapshot().points).toBe(25);
    expect(quest.toSnapshot().requiresApproval).toBe(false);
    expect(quest.toSnapshot().recurrence).toEqual({ type: "weekdays", days: [1, 3, 5] });

    expect(() => {
      quest.update({
        encryptedPayload: UPDATED_PAYLOAD,
        points: 0,
        requiresApproval: false,
        recurrence: { type: "daily" },
        nowMs: 6000,
      });
    }).toThrow(DomainError);

    quest.archive(7000);
    expect(quest.toSnapshot().status).toBe("archived");

    expect(() => {
      quest.update({
        encryptedPayload: UPDATED_PAYLOAD,
        points: 10,
        requiresApproval: false,
        recurrence: { type: "none" },
        nowMs: 8000,
      });
    }).toThrow(DomainError);
  });

  it("validates quest title and optional description lengths", () => {
    expect(
      validateQuestPayload({ title: "  Make the bed  ", description: "  Fluff pillows " }),
    ).toEqual({
      title: "Make the bed",
      description: "Fluff pillows",
    });

    expect(() => validateQuestPayload({ title: "   ", description: "" })).toThrow(DomainError);
  });

  it("increments streaks across consecutive daily cycles and quietly resets streak when a cycle is missed", () => {
    const day1 = Date.UTC(2026, 10, 28, 18, 0, 0);
    const day2 = Date.UTC(2026, 10, 29, 18, 0, 0);
    const day4 = Date.UTC(2026, 11, 1, 18, 0, 0);

    const quest = Quest.create({
      id: "quest-daily",
      encryptedPayload: SAMPLE_PAYLOAD,
      points: 10,
      requiresApproval: false,
      recurrence: { type: "daily" },
      sortOrder: 1,
      timezone: "UTC",
      nowMs: day1,
    });

    quest.completeDirect(day1);
    expect(quest.toSnapshot().status).toBe("completed");
    expect(quest.toSnapshot().streakCount).toBe(1);
    expect(quest.toSnapshot().lastCompletedCycle).toBe("2026-11-28");

    expect(quest.syncCycle(day2, "UTC")).toBe(true);
    expect(quest.toSnapshot().status).toBe("open");
    expect(quest.toSnapshot().streakCount).toBe(1);
    expect(quest.toSnapshot().currentCycleKey).toBe("2026-11-29");

    quest.completeDirect(day2);
    expect(quest.toSnapshot().streakCount).toBe(2);

    expect(quest.syncCycle(day4, "UTC")).toBe(true);
    expect(quest.toSnapshot().status).toBe("open");
    expect(quest.toSnapshot().streakCount).toBe(0);
    expect(quest.toSnapshot().currentCycleKey).toBe("2026-12-01");
  });

  it("handles approval submission, rejection with feedback note, and approval streak increment", () => {
    const now = Date.UTC(2026, 10, 30, 18, 0, 0);
    const quest = Quest.create({
      id: "quest-approval",
      encryptedPayload: SAMPLE_PAYLOAD,
      points: 20,
      requiresApproval: true,
      recurrence: { type: "weekdays", days: [1, 3, 5] },
      sortOrder: 1,
      timezone: "UTC",
      nowMs: now,
    });

    expect(() => {
      quest.completeDirect(now);
    }).toThrow(DomainError);

    quest.submitForApproval({
      submissionId: "sub-1",
      pendingNoteEnc: SAMPLE_PAYLOAD,
      nowMs: now + 1000,
    });
    expect(quest.toSnapshot().status).toBe("pending_approval");
    expect(quest.toSnapshot().pendingNoteEnc).toEqual(SAMPLE_PAYLOAD);

    quest.reject({
      rejectionNoteEnc: UPDATED_PAYLOAD,
      nowMs: now + 2000,
    });
    expect(quest.toSnapshot().status).toBe("open");
    expect(quest.toSnapshot().pendingNoteEnc).toBeNull();
    expect(quest.toSnapshot().lastRejectionNoteEnc).toEqual(UPDATED_PAYLOAD);
    expect(quest.toSnapshot().streakCount).toBe(0);

    quest.submitForApproval({
      submissionId: "sub-2",
      pendingNoteEnc: null,
      nowMs: now + 3000,
    });
    quest.approve(now + 4000, UPDATED_PAYLOAD);
    expect(quest.toSnapshot().status).toBe("completed");
    expect(quest.toSnapshot().streakCount).toBe(1);
    expect(quest.toSnapshot().lastRejectionNoteEnc).toBeNull();
    expect(quest.toSnapshot().lastApprovalNoteEnc).toEqual(UPDATED_PAYLOAD);

    // Next weekday cycle clears lastApprovalNoteEnc when reopening
    expect(quest.syncCycle(Date.UTC(2026, 11, 2, 18, 0, 0), "UTC")).toBe(true);
    expect(quest.toSnapshot().status).toBe("open");
    expect(quest.toSnapshot().lastApprovalNoteEnc).toBeNull();
  });
});
