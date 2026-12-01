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

  it("freezes recurring cycles during Pause Mode and bridges streaks cleanly on resume", () => {
    const day1 = Date.UTC(2026, 10, 28, 18, 0, 0);
    const day2 = Date.UTC(2026, 10, 29, 18, 0, 0);
    const pauseStart = Date.UTC(2026, 10, 30, 9, 0, 0);
    const midVacation = Date.UTC(2026, 11, 3, 18, 0, 0);
    const resumeDay = Date.UTC(2026, 11, 6, 10, 0, 0);
    const afterResumeMiss = Date.UTC(2026, 11, 7, 10, 0, 0);

    const daily = Quest.create({
      id: "quest-daily-pause",
      encryptedPayload: SAMPLE_PAYLOAD,
      points: 10,
      requiresApproval: false,
      recurrence: { type: "daily" },
      sortOrder: 1,
      timezone: "UTC",
      nowMs: day1,
    });
    daily.completeDirect(day1);
    daily.syncCycle(day2, "UTC");
    daily.completeDirect(day2);
    expect(daily.toSnapshot().streakCount).toBe(2);

    // While paused, syncCycle is a no-op and streak stays frozen across skipped days
    expect(daily.syncCycle(midVacation, "UTC", true)).toBe(false);
    expect(daily.toSnapshot().streakCount).toBe(2);
    expect(daily.toSnapshot().currentCycleKey).toBe("2026-11-29");
    expect(daily.toSnapshot().status).toBe("completed");

    // Resume on Dec 6 (pause started Nov 30, while streak from Nov 29 was still alive)
    expect(daily.resumeFromPause(pauseStart, resumeDay, "UTC")).toBe(true);
    expect(daily.toSnapshot().status).toBe("open");
    expect(daily.toSnapshot().currentCycleKey).toBe("2026-12-06");
    expect(daily.toSnapshot().streakCount).toBe(2);
    expect(daily.toSnapshot().lastCompletedCycle).toBe("2026-12-05");

    // Completing on resume day increments streak from 2 -> 3
    daily.completeDirect(resumeDay);
    expect(daily.toSnapshot().streakCount).toBe(3);

    // Next day reopens normally with streak intact
    expect(daily.syncCycle(afterResumeMiss, "UTC", false)).toBe(true);
    expect(daily.toSnapshot().streakCount).toBe(3);
  });

  it("preserves weekday and weekly streaks across multi-week vacation and resets already-broken streaks", () => {
    // 2026-11-30 is Monday (day 1)
    const mon1 = Date.UTC(2026, 10, 30, 12, 0, 0);
    const pauseAt = Date.UTC(2026, 10, 30, 20, 0, 0);
    // Two weeks later: 2026-12-16 is Wednesday (day 3)
    const wed3 = Date.UTC(2026, 11, 16, 12, 0, 0);

    const weekdayQuest = Quest.create({
      id: "quest-weekday-pause",
      encryptedPayload: SAMPLE_PAYLOAD,
      points: 15,
      requiresApproval: false,
      recurrence: { type: "weekdays", days: [1, 3, 5] },
      sortOrder: 1,
      timezone: "UTC",
      nowMs: mon1,
    });
    weekdayQuest.completeDirect(mon1);
    expect(weekdayQuest.toSnapshot().streakCount).toBe(1);

    expect(weekdayQuest.syncCycle(wed3, "UTC", true)).toBe(false);
    expect(weekdayQuest.resumeFromPause(pauseAt, wed3, "UTC")).toBe(true);
    expect(weekdayQuest.toSnapshot().currentCycleKey).toBe("2026-12-16");
    expect(weekdayQuest.toSnapshot().streakCount).toBe(1);
    weekdayQuest.completeDirect(wed3);
    expect(weekdayQuest.toSnapshot().streakCount).toBe(2);

    const weeklyQuest = Quest.create({
      id: "quest-weekly-pause",
      encryptedPayload: SAMPLE_PAYLOAD,
      points: 30,
      requiresApproval: false,
      recurrence: { type: "weekly", dayOfWeek: 1 },
      sortOrder: 2,
      timezone: "UTC",
      nowMs: mon1,
    });
    weeklyQuest.completeDirect(mon1);
    const mon4 = Date.UTC(2026, 11, 21, 12, 0, 0);
    expect(weeklyQuest.resumeFromPause(pauseAt, mon4, "UTC")).toBe(true);
    expect(weeklyQuest.toSnapshot().currentCycleKey).toBe("2026-12-21");
    expect(weeklyQuest.toSnapshot().streakCount).toBe(1);
    weeklyQuest.completeDirect(mon4);
    expect(weeklyQuest.toSnapshot().streakCount).toBe(2);

    // Already-broken streak before pause resets to 0 on resume
    const brokenQuest = Quest.create({
      id: "quest-broken-before-pause",
      encryptedPayload: SAMPLE_PAYLOAD,
      points: 10,
      requiresApproval: false,
      recurrence: { type: "daily" },
      sortOrder: 3,
      timezone: "UTC",
      nowMs: Date.UTC(2026, 10, 20, 12, 0, 0),
    });
    brokenQuest.completeDirect(Date.UTC(2026, 10, 20, 12, 0, 0));
    expect(brokenQuest.toSnapshot().streakCount).toBe(1);
    // Pause did not start until Nov 25 (missed Nov 21-24 already!)
    expect(
      brokenQuest.resumeFromPause(
        Date.UTC(2026, 10, 25, 12, 0, 0),
        Date.UTC(2026, 11, 1, 12, 0, 0),
        "UTC",
      ),
    ).toBe(true);
    expect(brokenQuest.toSnapshot().streakCount).toBe(0);
    expect(brokenQuest.toSnapshot().status).toBe("open");
  });
});
