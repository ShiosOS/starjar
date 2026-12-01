import type { QuestSnapshot } from "../quests/quest";
import { assertNever } from "../shared/exhaustive";
import type { ActivityEntry } from "./activity-entry";

export const WEEKLY_RECAP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface WeeklyRecapSummary {
  readonly windowDays: 7;
  readonly starsEarned: number;
  readonly tasksCompleted: number;
  readonly activeStreaks: number;
  readonly longestStreak: number;
  readonly rewardsEnjoyed: number;
  readonly hasActivity: boolean;
}

export interface WeeklyRecapInput {
  readonly entries: readonly ActivityEntry[];
  readonly quests: readonly QuestSnapshot[];
  readonly nowMs: number;
}

export function computeWeeklyRecap(input: WeeklyRecapInput): WeeklyRecapSummary {
  const windowStart = input.nowMs - WEEKLY_RECAP_WINDOW_MS;
  let rawStarsEarned = 0;
  let tasksCompleted = 0;
  let rewardsEnjoyed = 0;

  for (const entry of input.entries) {
    if (entry.createdAt < windowStart || entry.createdAt > input.nowMs) {
      continue;
    }
    switch (entry.entryType) {
      case "quest_completed":
      case "quest_approved":
        tasksCompleted += 1;
        if (entry.delta > 0) {
          rawStarsEarned += entry.delta;
        }
        break;
      case "makeup_cleared":
        if (entry.delta > 0) {
          rawStarsEarned += entry.delta;
        }
        break;
      case "bonus_awarded":
        if (entry.refId === null && entry.delta > 0) {
          rawStarsEarned += entry.delta;
        }
        break;
      case "points_deducted":
        if (entry.refId !== null && entry.delta < 0) {
          rawStarsEarned += entry.delta;
        }
        break;
      case "reward_redeemed":
        rewardsEnjoyed += 1;
        break;
      case "reward_refunded":
      case "role_swapped":
      case "balance_reset":
        break;
      default:
        assertNever(entry.entryType, "Unhandled activity entry type in weekly recap");
    }
  }

  const starsEarned = Math.max(0, rawStarsEarned);
  let activeStreaks = 0;
  let longestStreak = 0;

  for (const quest of input.quests) {
    if (quest.status === "archived") {
      continue;
    }
    if (quest.streakCount > 0) {
      activeStreaks += 1;
      if (quest.streakCount > longestStreak) {
        longestStreak = quest.streakCount;
      }
    }
  }

  const hasActivity =
    starsEarned > 0 || tasksCompleted > 0 || rewardsEnjoyed > 0 || activeStreaks > 0;

  return {
    windowDays: 7,
    starsEarned,
    tasksCompleted,
    activeStreaks,
    longestStreak,
    rewardsEnjoyed,
    hasActivity,
  };
}
