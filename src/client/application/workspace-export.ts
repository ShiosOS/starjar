import type { AppStateSnapshot } from "./controller-types";

export function buildHouseholdExportJson(state: AppStateSnapshot, nowMs: number): string | null {
  if (state.session?.kind !== "ready") {
    return null;
  }
  const { household, profile } = state.session;
  const exportPayload = {
    app: "Starjar",
    exportedAt: new Date(nowMs).toISOString(),
    jarId: state.activeJarId,
    jarStatus: state.activeJarSummary?.jar.status ?? "active",
    household: {
      assignerSlot: household.assignerSlot,
      balance: household.balance,
      timezone: household.timezone,
      pausedAt: household.pausedAt,
      pinnedRewardId: household.pinnedRewardId,
      version: household.version,
      updatedAt: household.updatedAt,
    },
    profile,
    tasks: state.questItems.map((item) => ({
      id: item.quest.id,
      title: item.payload.title,
      description: item.payload.description,
      points: item.quest.points,
      requiresApproval: item.quest.requiresApproval,
      recurrence: item.quest.recurrence,
      status: item.quest.status,
      streakCount: item.quest.streakCount,
      pendingNote: item.pendingNote,
      lastRejectionNote: item.lastRejectionNote,
      lastApprovalNote: item.lastApprovalNote,
    })),
    rules: state.ruleItems.map((item) => ({
      id: item.rule.id,
      title: item.payload.title,
      detail: item.payload.detail,
      defaultBonusPoints: item.rule.defaultBonusPoints,
      defaultDeductionPoints: item.rule.defaultDeductionPoints,
    })),
    rewards: state.rewardItems.map((item) => ({
      id: item.reward.id,
      title: item.payload.title,
      description: item.payload.description,
      cost: item.reward.cost,
      stockRemaining: item.reward.stockRemaining,
      cooldownHours: item.reward.cooldownHours,
      active: item.reward.active,
    })),
    redemptions: state.redemptionItems.map((item) => ({
      id: item.redemption.id,
      rewardTitle: item.snapshot.title,
      cost: item.redemption.cost,
      status: item.redemption.status,
      redeemedBy: item.redemption.redeemedBy,
      resolvedNote: item.resolvedNote,
      createdAt: item.redemption.createdAt,
      resolvedAt: item.redemption.resolvedAt,
    })),
    history: state.activityItems.map((item) => ({
      seq: item.entry.seq,
      id: item.entry.id,
      entryType: item.entry.entryType,
      delta: item.entry.delta,
      balanceAfter: item.entry.balanceAfter,
      actorSlot: item.entry.actorSlot,
      note: item.note,
      createdAt: item.entry.createdAt,
    })),
    themes: {
      local: state.localCustomThemes.map((item) => ({
        id: item.id,
        name: item.payload.name,
        definition: item.payload.definition,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      })),
      household: state.sharedCustomThemes.map((item) => ({
        id: item.id,
        name: item.payload.name,
        definition: item.payload.definition,
        createdBy: item.createdBy,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      })),
    },
  };
  return JSON.stringify(exportPayload, null, 2);
}
