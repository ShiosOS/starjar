import type { ActivityEntry } from "../../shared/domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../shared/domain/household/household";
import type {
  DecryptedActivityItem,
  DecryptedQuestItem,
  DecryptedRedemptionItem,
  DecryptedRewardItem,
  OfflineMutationPayload,
  QueuedOfflineMutation,
} from "./ports";

export interface OptimisticWorkspaceState {
  readonly household: HouseholdSnapshot;
  readonly questItems: readonly DecryptedQuestItem[];
  readonly rewardItems: readonly DecryptedRewardItem[];
  readonly redemptionItems: readonly DecryptedRedemptionItem[];
  readonly activityItems: readonly DecryptedActivityItem[];
}

function nextOptimisticSeq(activityItems: readonly DecryptedActivityItem[]): number {
  return (activityItems[0]?.entry.seq ?? 0) + 1;
}

function prependActivity(
  existing: readonly DecryptedActivityItem[],
  item: DecryptedActivityItem,
): readonly DecryptedActivityItem[] {
  return [item, ...existing.filter((entry) => entry.entry.id !== item.entry.id)];
}

export function formatMutationSummary(
  payload: OfflineMutationPayload,
  currencyName: string,
): string {
  switch (payload.kind) {
    case "adjust_points": {
      const sign = payload.adjustmentKind === "bonus" ? "+" : "-";
      const base = `${sign}${payload.amount} ${currencyName}`;
      return payload.note !== null ? `${base}: ${payload.note}` : base;
    }
    case "complete_quest":
      return payload.requiresApproval
        ? `Submit task: ${payload.questTitle}`
        : `Complete task: ${payload.questTitle}, +${payload.points} ${currencyName}`;
    case "approve_quest":
      return `Approve task: ${payload.questTitle}, +${payload.points} ${currencyName}`;
    case "redeem_reward":
      return `Redeem reward: ${payload.rewardSnapshot.title}, -${payload.cost} ${currencyName}`;
  }
}

export function applyOptimisticMutation(
  workspace: OptimisticWorkspaceState,
  payload: OfflineMutationPayload,
  nowMs: number,
): OptimisticWorkspaceState {
  switch (payload.kind) {
    case "adjust_points": {
      const delta = payload.adjustmentKind === "bonus" ? payload.amount : -payload.amount;
      const nextBalance = workspace.household.balance + delta;
      const entry: ActivityEntry = {
        seq: nextOptimisticSeq(workspace.activityItems),
        id: payload.entryId,
        entryType: payload.adjustmentKind === "bonus" ? "bonus_awarded" : "points_deducted",
        delta,
        balanceAfter: nextBalance,
        actorSlot: payload.actorSlot,
        refId: null,
        encryptedMeta: payload.encryptedMeta,
        createdAt: nowMs,
        reactions: [],
      };
      return {
        ...workspace,
        household: {
          ...workspace.household,
          balance: nextBalance,
          updatedAt: nowMs,
        },
        activityItems: prependActivity(workspace.activityItems, {
          entry,
          note: payload.note,
        }),
      };
    }

    case "complete_quest": {
      if (payload.requiresApproval) {
        return {
          ...workspace,
          questItems: workspace.questItems.map((item) =>
            item.quest.id !== payload.questId
              ? item
              : {
                  ...item,
                  quest: {
                    ...item.quest,
                    status: "pending_approval",
                    pendingSubmissionId: payload.submissionId,
                    pendingNoteEnc: payload.encryptedNote,
                    lastRejectionNoteEnc: null,
                    lastApprovalNoteEnc: null,
                    updatedAt: nowMs,
                  },
                  pendingNote: payload.pendingNote,
                  lastRejectionNote: null,
                  lastApprovalNote: null,
                },
          ),
        };
      }

      const nextBalance = workspace.household.balance + payload.points;
      const entry: ActivityEntry = {
        seq: nextOptimisticSeq(workspace.activityItems),
        id: payload.entryId,
        entryType: "quest_completed",
        delta: payload.points,
        balanceAfter: nextBalance,
        actorSlot: payload.actorSlot,
        refId: payload.questId,
        encryptedMeta: payload.encryptedActivityMeta,
        createdAt: nowMs,
        reactions: [],
      };
      return {
        ...workspace,
        household: {
          ...workspace.household,
          balance: nextBalance,
          updatedAt: nowMs,
        },
        questItems: workspace.questItems.map((item) =>
          item.quest.id !== payload.questId
            ? item
            : {
                ...item,
                quest: {
                  ...item.quest,
                  status: "completed",
                  streakCount: item.quest.streakCount + 1,
                  lastCompletedCycle: item.quest.currentCycleKey,
                  pendingSubmissionId: null,
                  pendingNoteEnc: null,
                  lastRejectionNoteEnc: null,
                  lastApprovalNoteEnc: null,
                  updatedAt: nowMs,
                },
                pendingNote: null,
                lastRejectionNote: null,
                lastApprovalNote: null,
              },
        ),
        activityItems: prependActivity(workspace.activityItems, {
          entry,
          note: payload.activityNote,
        }),
      };
    }

    case "approve_quest": {
      const nextBalance = workspace.household.balance + payload.points;
      const entry: ActivityEntry = {
        seq: nextOptimisticSeq(workspace.activityItems),
        id: payload.entryId,
        entryType: "quest_approved",
        delta: payload.points,
        balanceAfter: nextBalance,
        actorSlot: payload.actorSlot,
        refId: payload.questId,
        encryptedMeta: payload.encryptedActivityMeta,
        createdAt: nowMs,
        reactions: [],
      };
      return {
        ...workspace,
        household: {
          ...workspace.household,
          balance: nextBalance,
          updatedAt: nowMs,
        },
        questItems: workspace.questItems.map((item) =>
          item.quest.id !== payload.questId
            ? item
            : {
                ...item,
                quest: {
                  ...item.quest,
                  status: "completed",
                  streakCount: item.quest.streakCount + 1,
                  lastCompletedCycle: item.quest.currentCycleKey,
                  pendingSubmissionId: null,
                  pendingNoteEnc: null,
                  lastRejectionNoteEnc: null,
                  lastApprovalNoteEnc: payload.encryptedApprovalNote,
                  updatedAt: nowMs,
                },
                pendingNote: null,
                lastRejectionNote: null,
                lastApprovalNote: payload.approvalNote,
              },
        ),
        activityItems: prependActivity(workspace.activityItems, {
          entry,
          note: payload.activityNote,
        }),
      };
    }

    case "redeem_reward": {
      const nextBalance = workspace.household.balance - payload.cost;
      const entry: ActivityEntry = {
        seq: nextOptimisticSeq(workspace.activityItems),
        id: payload.entryId,
        entryType: "reward_redeemed",
        delta: -payload.cost,
        balanceAfter: nextBalance,
        actorSlot: payload.actorSlot,
        refId: payload.redemptionId,
        encryptedMeta: payload.encryptedActivityMeta,
        createdAt: nowMs,
        reactions: [],
      };
      const optimisticRedemption: DecryptedRedemptionItem = {
        redemption: {
          id: payload.redemptionId,
          rewardId: payload.rewardId,
          encryptedSnapshot: payload.encryptedSnapshot,
          cost: payload.cost,
          status: "pending",
          redeemedBy: payload.actorSlot,
          resolvedNoteEnc: null,
          createdAt: nowMs,
          resolvedAt: null,
        },
        snapshot: payload.rewardSnapshot,
        resolvedNote: null,
      };
      return {
        ...workspace,
        household: {
          ...workspace.household,
          balance: nextBalance,
          pinnedRewardId:
            workspace.household.pinnedRewardId === payload.rewardId
              ? null
              : workspace.household.pinnedRewardId,
          updatedAt: nowMs,
        },
        rewardItems: workspace.rewardItems.map((item) =>
          item.reward.id !== payload.rewardId
            ? item
            : {
                ...item,
                reward: {
                  ...item.reward,
                  stockRemaining:
                    item.reward.stockRemaining === null
                      ? null
                      : Math.max(0, item.reward.stockRemaining - 1),
                  lastRedeemedAt: nowMs,
                  updatedAt: nowMs,
                },
              },
        ),
        redemptionItems: [
          optimisticRedemption,
          ...workspace.redemptionItems.filter(
            (item) => item.redemption.id !== payload.redemptionId,
          ),
        ],
        activityItems: prependActivity(workspace.activityItems, {
          entry,
          note: payload.rewardSnapshot.title,
        }),
      };
    }
  }
}

export function applyPendingMutations(
  workspace: OptimisticWorkspaceState,
  queue: readonly QueuedOfflineMutation[],
): OptimisticWorkspaceState {
  let current = workspace;
  for (const item of queue) {
    if (item.status === "pending") {
      current = applyOptimisticMutation(current, item.payload, item.createdAt);
    }
  }
  return current;
}
