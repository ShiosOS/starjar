import { describe, expect, it } from "vitest";
import {
  ACTIVITY_REACTIONS,
  parseActivityReaction,
  validateOptionalNote,
  validatePositivePointAmount,
  type ActivityEntry,
} from "../../../src/shared/domain/activity/activity-entry";
import {
  computeWeeklyRecap,
  WEEKLY_RECAP_WINDOW_MS,
  type WeeklyRecapSummary,
} from "../../../src/shared/domain/activity/weekly-recap";
import { Household } from "../../../src/shared/domain/household/household";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import type { QuestSnapshot } from "../../../src/shared/domain/quests/quest";
import { DomainError } from "../../../src/shared/domain/shared/errors";

const SAMPLE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "AAAAAAAAAAAAAAAA",
  ct: "BBBBBBBBBBBBBBBBBBBBBBBB",
};

const NOTE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "CCCCCCCCCCCCCCCC",
  ct: "DDDDDDDDDDDDDDDDDDDDDDDD",
};

const FINGERPRINT = "0123456789abcdef0123456789abcdef";

function makeEntry(overrides: Partial<ActivityEntry> & { readonly id: string }): ActivityEntry {
  return {
    seq: 1,
    entryType: "quest_completed",
    delta: 10,
    balanceAfter: 10,
    actorSlot: "member_b",
    refId: null,
    encryptedMeta: null,
    createdAt: 10_000_000_000,
    reactions: [],
    ...overrides,
  };
}

function makeQuest(overrides: Partial<QuestSnapshot> & { readonly id: string }): QuestSnapshot {
  return {
    encryptedPayload: SAMPLE_ENVELOPE,
    points: 10,
    requiresApproval: false,
    recurrence: { type: "daily" },
    status: "open",
    currentCycleKey: "2026-12-01",
    streakCount: 0,
    lastCompletedCycle: null,
    pendingSubmissionId: null,
    pendingNoteEnc: null,
    lastRejectionNoteEnc: null,
    lastApprovalNoteEnc: null,
    sortOrder: 1,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe("Story 2.1: Points Balance, Bonus/Deduction & Activity Invariants", () => {
  it("validates positive integer point amounts, optional notes, and emoji reactions", () => {
    expect(validatePositivePointAmount(15)).toBe(15);
    expect(() => validatePositivePointAmount(0)).toThrow(DomainError);
    expect(() => validatePositivePointAmount(-5)).toThrow(DomainError);
    expect(() => validatePositivePointAmount(2.5)).toThrow(DomainError);
    expect(() => validatePositivePointAmount(Number.NaN)).toThrow(DomainError);

    expect(validateOptionalNote("   ")).toBeNull();
    expect(validateOptionalNote("  Great job!  ")).toBe("Great job!");
    expect(() => validateOptionalNote("x".repeat(281))).toThrow(DomainError);

    for (const emoji of ACTIVITY_REACTIONS) {
      expect(parseActivityReaction(emoji)).toBe(emoji);
    }
    expect(parseActivityReaction("🔥")).toBeNull();
    expect(parseActivityReaction("")).toBeNull();
  });

  it("awards bonus points and deducts into negative debt as Assigner", () => {
    const household = Household.initialize({
      assignerSlot: "member_a",
      keyFingerprint: FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    const bonus1 = household.adjustPoints({
      actor: "member_a",
      kind: "bonus",
      amount: 20,
      entryId: "entry-1",
      encryptedMeta: null,
      nowMs: 2000,
    });
    expect(bonus1.entryType).toBe("bonus_awarded");
    expect(bonus1.delta).toBe(20);
    expect(bonus1.balanceAfter).toBe(20);

    const bonus2 = household.adjustPoints({
      actor: "member_a",
      kind: "bonus",
      amount: 15,
      entryId: "entry-2",
      encryptedMeta: NOTE_ENVELOPE,
      nowMs: 3000,
    });
    expect(bonus2.balanceAfter).toBe(35);
    expect(bonus2.encryptedMeta).toEqual(NOTE_ENVELOPE);

    const deduction = household.adjustPoints({
      actor: "member_a",
      kind: "deduction",
      amount: 50,
      entryId: "entry-3",
      encryptedMeta: NOTE_ENVELOPE,
      nowMs: 4000,
    });
    expect(deduction.entryType).toBe("points_deducted");
    expect(deduction.delta).toBe(-50);
    expect(deduction.balanceAfter).toBe(-15);
    expect(household.toSnapshot().balance).toBe(-15);
    expect(household.toSnapshot().version).toBe(4);
  });

  it("rejects point adjustments from the Earner with UNAUTHORIZED_ROLE", () => {
    const household = Household.initialize({
      assignerSlot: "member_a",
      keyFingerprint: FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    expect(() => {
      household.adjustPoints({
        actor: "member_b",
        kind: "bonus",
        amount: 10,
        entryId: "entry-bad",
        encryptedMeta: null,
        nowMs: 2000,
      });
    }).toThrow(DomainError);

    expect(household.toSnapshot().balance).toBe(0);
  });

  it("computes a pure deterministic 7-day weekly recap with boundary filtering, reversals, and streaks", () => {
    const nowMs = Date.UTC(2026, 11, 1, 18, 0, 0);
    const exactStart = nowMs - WEEKLY_RECAP_WINDOW_MS;

    const empty: WeeklyRecapSummary = computeWeeklyRecap({
      entries: [],
      quests: [makeQuest({ id: "q-archived", status: "archived", streakCount: 9 })],
      nowMs,
    });
    expect(empty).toEqual({
      windowDays: 7,
      starsEarned: 0,
      tasksCompleted: 0,
      activeStreaks: 0,
      longestStreak: 0,
      rewardsEnjoyed: 0,
      hasActivity: false,
    });

    const entries: ActivityEntry[] = [
      makeEntry({
        id: "old-quest",
        entryType: "quest_completed",
        delta: 50,
        createdAt: exactStart - 1,
      }),
      makeEntry({
        id: "future-quest",
        entryType: "quest_completed",
        delta: 50,
        createdAt: nowMs + 1,
      }),
      makeEntry({ id: "q1", entryType: "quest_completed", delta: 10, createdAt: exactStart }),
      makeEntry({ id: "q2", entryType: "quest_approved", delta: 15, createdAt: nowMs - 3_600_000 }),
      makeEntry({ id: "m1", entryType: "makeup_cleared", delta: 5, createdAt: nowMs - 2_000_000 }),
      makeEntry({ id: "b1", entryType: "bonus_awarded", delta: 20, createdAt: nowMs - 1_500_000 }),
      makeEntry({
        id: "b1-undo",
        entryType: "points_deducted",
        delta: -20,
        refId: "b1",
        createdAt: nowMs - 1_400_000,
      }),
      makeEntry({ id: "b2", entryType: "bonus_awarded", delta: 12, createdAt: nowMs - 1_000_000 }),
      makeEntry({ id: "d1", entryType: "points_deducted", delta: -8, createdAt: nowMs - 900_000 }),
      makeEntry({
        id: "d1-undo",
        entryType: "bonus_awarded",
        delta: 8,
        refId: "d1",
        createdAt: nowMs - 800_000,
      }),
      makeEntry({ id: "r1", entryType: "reward_redeemed", delta: -25, createdAt: nowMs - 500_000 }),
      makeEntry({
        id: "r1-ref",
        entryType: "reward_refunded",
        delta: 25,
        createdAt: nowMs - 400_000,
      }),
      makeEntry({ id: "swap-1", entryType: "role_swapped", delta: 0, createdAt: nowMs - 200_000 }),
      makeEntry({
        id: "reset-1",
        entryType: "balance_reset",
        delta: -10,
        createdAt: nowMs - 100_000,
      }),
    ];

    const quests: QuestSnapshot[] = [
      makeQuest({ id: "q-a", status: "completed", streakCount: 5 }),
      makeQuest({ id: "q-b", status: "open", streakCount: 2 }),
      makeQuest({ id: "q-c", status: "open", streakCount: 0 }),
      makeQuest({ id: "q-arch", status: "archived", streakCount: 12 }),
    ];

    const summary = computeWeeklyRecap({ entries, quests, nowMs });
    expect(summary).toEqual({
      windowDays: 7,
      starsEarned: 42,
      tasksCompleted: 2,
      activeStreaks: 2,
      longestStreak: 5,
      rewardsEnjoyed: 1,
      hasActivity: true,
    });

    const clamped = computeWeeklyRecap({
      entries: [
        makeEntry({
          id: "old-bonus-undo",
          entryType: "points_deducted",
          delta: -50,
          refId: "ancient-bonus",
          createdAt: nowMs - 1000,
        }),
      ],
      quests: [],
      nowMs,
    });
    expect(clamped.starsEarned).toBe(0);
    expect(clamped.hasActivity).toBe(false);
  });

  it("excludes one-off tasks from active streaks, refunded redemptions by refId, and out-of-window bonus reversals in weekly recap", () => {
    const nowMs = Date.UTC(2026, 11, 1, 18, 0, 0);
    const recap = computeWeeklyRecap({
      entries: [
        makeEntry({
          id: "red-entry-1",
          entryType: "reward_redeemed",
          delta: -30,
          refId: "red-1",
          createdAt: nowMs - 10_000,
        }),
        makeEntry({
          id: "red-refund-1",
          entryType: "reward_refunded",
          delta: 30,
          refId: "red-1",
          createdAt: nowMs - 5_000,
        }),
        makeEntry({
          id: "red-entry-2",
          entryType: "reward_redeemed",
          delta: -15,
          refId: "red-2",
          createdAt: nowMs - 4_000,
        }),
        makeEntry({
          id: "in-window-bonus",
          entryType: "bonus_awarded",
          delta: 20,
          createdAt: nowMs - 3_000,
        }),
        makeEntry({
          id: "old-bonus-reversal",
          entryType: "points_deducted",
          delta: -50,
          refId: "bonus-from-last-month",
          createdAt: nowMs - 2_000,
        }),
      ],
      quests: [
        makeQuest({
          id: "q-one-off",
          recurrence: { type: "none" },
          status: "completed",
          streakCount: 1,
        }),
        makeQuest({
          id: "q-daily",
          recurrence: { type: "daily" },
          status: "completed",
          streakCount: 4,
        }),
      ],
      nowMs,
    });

    expect(recap.rewardsEnjoyed).toBe(1);
    expect(recap.starsEarned).toBe(20);
    expect(recap.activeStreaks).toBe(1);
    expect(recap.longestStreak).toBe(4);
  });
});
