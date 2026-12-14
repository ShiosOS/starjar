import {
  validateOptionalNote,
  validatePositivePointAmount,
  type ActivityReaction,
  type PointAdjustmentKind,
} from "../../shared/domain/activity/activity-entry";
import {
  MAX_LOCAL_CUSTOM_THEMES,
  themePreferenceFromSelection,
  validateCustomThemePayload,
  type ActiveThemeSelection,
  type CustomThemeScope,
  type SavedCustomTheme,
} from "../../shared/domain/device/device-preferences";
import {
  validateHouseholdProfile,
  validateQuickNotePresets,
  type HouseholdProfile,
  type QuickNotePreset,
  type RoleSwapBalanceMode,
} from "../../shared/domain/household/household";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import { validateQuestPayload } from "../../shared/domain/quests/quest";
import { validateRecurrenceSchedule } from "../../shared/domain/quests/recurrence";
import { validateRewardPayload } from "../../shared/domain/rewards/reward";
import { validateHouseRulePayload } from "../../shared/domain/rules/house-rule";
import { DomainError } from "../../shared/domain/shared/errors";
import { errorText, type AppController, type ControllerRuntime } from "./controller-types";
import {
  ApiHttpError,
  isNetworkError,
  type DecryptedActivityItem,
  type DecryptedHouseRuleItem,
  type DecryptedQuestItem,
  type DecryptedRedemptionItem,
  type DecryptedRewardItem,
  type HouseRuleDraftInput,
  type OfflineMutationPayload,
  type QuestDraftInput,
  type RewardDraftInput,
  type RuleSlipInput,
  type SaveCustomThemeInput,
} from "./ports";
import { formatMutationSummary } from "./optimistic-mutations";
import {
  activityMetaAad,
  profileAad,
  questNoteAad,
  questPayloadAad,
  redemptionAad,
  rewardPayloadAad,
  rulePayloadAad,
  themePayloadAad,
} from "./workspace-codec";

type WorkspaceMutationMethods = Pick<
  AppController,
  | "updateProfile"
  | "setPauseMode"
  | "pinGoalReward"
  | "saveQuickNotes"
  | "adjustPoints"
  | "undoLastAdjustment"
  | "reverseAdjustment"
  | "dismissUndoToast"
  | "reactToActivity"
  | "swapRoles"
  | "refreshActivity"
  | "loadMoreActivity"
  | "saveQuest"
  | "archiveQuest"
  | "completeQuest"
  | "approveQuest"
  | "rejectQuest"
  | "saveHouseRule"
  | "deleteHouseRule"
  | "recordRuleBonus"
  | "recordRuleSlip"
  | "saveReward"
  | "redeemReward"
  | "fulfillRedemption"
  | "refundRedemption"
  | "saveCustomTheme"
  | "deleteCustomTheme"
>;

export function createWorkspaceMutations(rt: ControllerRuntime): WorkspaceMutationMethods {
  let inFlightReversalTargetId: string | null = null;

  async function executeReversal(target: {
    readonly entryId: string;
    readonly kind: PointAdjustmentKind;
    readonly note: string | null;
    readonly idempotencyKey: string;
  }): Promise<boolean> {
    const snapshot = rt.getState();
    const currentKey = rt.getRawKey();
    if (snapshot.session?.kind !== "ready" || currentKey === null) {
      return false;
    }
    if (!rt.guardNotArchived()) {
      return false;
    }
    if (inFlightReversalTargetId === target.entryId) {
      return false;
    }
    if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
      rt.setState({ errorMessage: "Reversing an adjustment requires an internet connection." });
      return false;
    }

    const epoch = rt.nextEpoch();
    const jarId = snapshot.activeJarId;
    const profile = snapshot.session.profile;
    const previousUndoable = snapshot.undoableAdjustment;
    const clearingMatchingUndo = previousUndoable?.entryId === target.entryId;

    inFlightReversalTargetId = target.entryId;
    rt.beginBusy({
      errorMessage: null,
      ...(clearingMatchingUndo ? { undoableAdjustment: null } : {}),
    });

    try {
      const reversalEntryId = rt.deps.createId();
      const trimmedNote = target.note?.trim() ?? "";
      const rawReversalNote =
        trimmedNote.length > 0
          ? `Undo: ${trimmedNote}`.slice(0, 280)
          : target.kind === "bonus"
            ? "Undo bonus"
            : "Undo deduction";
      const { note, envelope } = await rt.codec.encryptOptionalNote(
        currentKey,
        activityMetaAad(reversalEntryId, jarId),
        rawReversalNote,
      );
      const response = await rt.deps.api.reversePointAdjustment(
        target.entryId,
        {
          entryId: reversalEntryId,
          encryptedMeta: envelope,
          idempotencyKey: target.idempotencyKey,
        },
        jarId,
      );
      const latest = rt.getState();
      if (epoch !== rt.getRequestEpoch() || jarId !== latest.activeJarId) {
        return true;
      }
      const existingWithoutDuplicate = latest.activityItems.filter(
        (item) => item.entry.id !== response.entry.id,
      );
      rt.setState({
        session: { kind: "ready", household: response.household, profile },
        activityItems: [{ entry: response.entry, note }, ...existingWithoutDuplicate],
        undoableAdjustment: null,
      });
      await rt.syncWorkspaceOrPersistCache(
        currentKey,
        response.household.assignerSlot,
        epoch,
        jarId,
      );
      return true;
    } catch (error) {
      if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
        const isConflict = error instanceof ApiHttpError && error.status === 409;
        const errorPatch = {
          errorMessage: errorText(error, "Failed to reverse adjustment."),
        };
        if (isConflict) {
          rt.setState({ ...errorPatch, undoableAdjustment: null });
        } else if (clearingMatchingUndo && isNetworkError(error)) {
          rt.setState({ ...errorPatch, undoableAdjustment: previousUndoable });
        } else {
          rt.setState(errorPatch);
        }
      }
      return false;
    } finally {
      inFlightReversalTargetId = null;
      rt.endBusy();
    }
  }

  async function adjustPoints(input: {
    readonly kind: PointAdjustmentKind;
    readonly amount: number;
    readonly note: string;
  }): Promise<boolean> {
    const snapshot = rt.getState();
    const currentKey = rt.getRawKey();
    if (snapshot.member === null || snapshot.session?.kind !== "ready" || currentKey === null) {
      return false;
    }
    if (!rt.guardNotArchived()) {
      return false;
    }
    const jarId = snapshot.activeJarId;
    const profile = snapshot.session.profile;
    const actorSlot = rt.effectiveActorSlot();
    let payload: Extract<OfflineMutationPayload, { readonly kind: "adjust_points" }>;
    try {
      const amount = validatePositivePointAmount(input.amount);
      const entryId = rt.deps.createId();
      const { note, envelope } = await rt.codec.encryptOptionalNote(
        currentKey,
        activityMetaAad(entryId, jarId),
        input.note,
      );
      payload = {
        kind: "adjust_points",
        idempotencyKey: rt.deps.createId(),
        adjustmentKind: input.kind,
        amount,
        entryId,
        encryptedMeta: envelope,
        note,
        actorSlot,
      };
    } catch (error) {
      rt.setState({ errorMessage: errorText(error, "Failed to adjust points.") });
      return false;
    }

    return rt.executeOptimisticMutation({
      payload,
      summary: formatMutationSummary(payload, profile.currencyName),
      fallbackError: "Failed to adjust points.",
      sendOnline: () =>
        rt.deps.api.adjustPoints(
          {
            kind: payload.adjustmentKind,
            amount: payload.amount,
            entryId: payload.entryId,
            encryptedMeta: payload.encryptedMeta,
            idempotencyKey: payload.idempotencyKey,
          },
          jarId,
        ),
      async onOnlineSuccess(response, rollback, key, currentProfile): Promise<void> {
        rt.setState({
          session: { kind: "ready", household: response.household, profile: currentProfile },
          activityItems: [{ entry: response.entry, note: payload.note }, ...rollback.activityItems],
          undoableAdjustment: {
            entryId: response.entry.id,
            kind: payload.adjustmentKind,
            amount: payload.amount,
            note: payload.note,
            reversalIdempotencyKey: rt.deps.createId(),
          },
        });
        await rt.persistOfflineCache(jarId);
        const sign = payload.adjustmentKind === "bonus" ? "+" : "-";
        rt.push.sendBestEffort(
          key,
          "points_adjusted",
          {
            title: `${currentProfile.currencyEmoji} ${sign}${payload.amount} ${currentProfile.currencyName}`,
            body: payload.note ?? "Balance updated",
            url: "/",
          },
          jarId,
        );
      },
    });
  }

  return {
    async updateProfile(profile: HouseholdProfile): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const jarId = snapshot.activeJarId;
      const epoch = rt.nextEpoch();
      rt.beginBusy({ errorMessage: null, savedNotice: null });
      try {
        const mergedQuickNotes = profile.quickNotes ?? snapshot.session.profile.quickNotes;
        const validated = validateHouseholdProfile({
          ...profile,
          ...(mergedQuickNotes !== undefined ? { quickNotes: mergedQuickNotes } : {}),
        });
        const encryptedProfile = await rt.deps.cipher.encryptJson(
          currentKey,
          profileAad(jarId),
          validated,
        );
        const dto = await rt.deps.api.updateHouseholdProfile({ encryptedProfile }, jarId);
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({
            session: { kind: "ready", household: dto.household, profile: validated },
            savedNotice: "Household labels saved.",
          });
          await rt.persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to save labels.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async setPauseMode(paused: boolean): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const epoch = rt.nextEpoch();
      const jarId = snapshot.activeJarId;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null, savedNotice: null });
      try {
        const dto = await rt.deps.api.setPauseMode(paused, jarId);
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        if (epoch !== rt.getRequestEpoch() || jarId !== rt.getState().activeJarId) {
          return true;
        }
        rt.setState({
          session: { kind: "ready", household: dto.household, profile },
          savedNotice: paused
            ? "Pause mode is on. Recurring streaks are protected."
            : "Pause mode is off.",
        });
        if (!paused) {
          const questsDto = await rt.deps.api.listQuests(false, jarId);
          const quests = await rt.codec.decryptQuests(currentKey, questsDto.quests, jarId);
          if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
            rt.setState({ questItems: quests });
          }
        }
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          await rt.persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to update pause mode.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async pinGoalReward(rewardId: string | null): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.session?.kind !== "ready" || rt.getRawKey() === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Pinning a goal requires an internet connection." });
        return false;
      }
      const epoch = rt.nextEpoch();
      const jarId = snapshot.activeJarId;
      const previousSession = snapshot.session;
      const profile = previousSession.profile;
      rt.beginBusy({
        errorMessage: null,
        session: {
          kind: "ready",
          household: { ...previousSession.household, pinnedRewardId: rewardId },
          profile,
        },
      });
      try {
        const dto = await rt.deps.api.setPinnedReward(rewardId, jarId);
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({
            session: { kind: "ready", household: dto.household, profile },
          });
          await rt.persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({
            session: previousSession,
            errorMessage: errorText(error, "Failed to update pinned goal."),
          });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async saveQuickNotes(presets: readonly QuickNotePreset[]): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const jarId = snapshot.activeJarId;
      const epoch = rt.nextEpoch();
      rt.beginBusy({ errorMessage: null });
      try {
        const validatedPresets = validateQuickNotePresets(presets);
        const nextProfile = validateHouseholdProfile({
          ...snapshot.session.profile,
          quickNotes: validatedPresets,
        });
        const encryptedProfile = await rt.deps.cipher.encryptJson(
          currentKey,
          profileAad(jarId),
          nextProfile,
        );
        const dto = await rt.deps.api.updateHouseholdProfile({ encryptedProfile }, jarId);
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({
            session: { kind: "ready", household: dto.household, profile: nextProfile },
          });
          await rt.persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to save quick notes.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    adjustPoints,

    async undoLastAdjustment(): Promise<boolean> {
      const target = rt.getState().undoableAdjustment;
      if (target === null) {
        return false;
      }
      return executeReversal({
        entryId: target.entryId,
        kind: target.kind,
        note: target.note,
        idempotencyKey: target.reversalIdempotencyKey,
      });
    },

    async reverseAdjustment(item: DecryptedActivityItem): Promise<boolean> {
      if (
        (item.entry.entryType !== "bonus_awarded" && item.entry.entryType !== "points_deducted") ||
        item.entry.refId !== null
      ) {
        return false;
      }
      const kind: PointAdjustmentKind =
        item.entry.entryType === "bonus_awarded" ? "bonus" : "deduction";
      const undoable = rt.getState().undoableAdjustment;
      const idempotencyKey =
        undoable?.entryId === item.entry.id ? undoable.reversalIdempotencyKey : rt.deps.createId();
      return executeReversal({
        entryId: item.entry.id,
        kind,
        note: item.note,
        idempotencyKey,
      });
    },

    dismissUndoToast(): void {
      if (rt.getState().undoableAdjustment !== null) {
        rt.setState({ undoableAdjustment: null });
      }
    },

    async reactToActivity(entryId: string, reaction: ActivityReaction): Promise<boolean> {
      const snapshot = rt.getState();
      if (
        snapshot.member === null ||
        snapshot.session?.kind !== "ready" ||
        rt.getRawKey() === null
      ) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Reactions require an internet connection." });
        return false;
      }
      const targetItem = snapshot.activityItems.find((item) => item.entry.id === entryId);
      if (targetItem === undefined) {
        return false;
      }

      const jarId = snapshot.activeJarId;
      const memberSlot = rt.effectiveActorSlot();
      const currentMemberId = snapshot.member.memberId ?? memberSlot;
      const isMine = (item: {
        readonly memberId?: string;
        readonly memberSlot: MemberSlot;
      }): boolean => (item.memberId ?? item.memberSlot) === currentMemberId;
      const existing = targetItem.entry.reactions.find(isMine);
      const nextReaction: ActivityReaction | null =
        existing?.reaction === reaction ? null : reaction;
      const previousReactions = targetItem.entry.reactions;
      const withoutMine = previousReactions.filter((item) => !isMine(item));
      const optimisticReactions =
        nextReaction === null
          ? withoutMine
          : [
              ...withoutMine,
              {
                memberId: currentMemberId,
                memberSlot,
                reaction: nextReaction,
                updatedAt: rt.nowFn(),
              },
            ];

      rt.setState({
        errorMessage: null,
        activityItems: snapshot.activityItems.map((item) =>
          item.entry.id === entryId
            ? { ...item, entry: { ...item.entry, reactions: optimisticReactions } }
            : item,
        ),
      });

      const epoch = rt.getRequestEpoch();
      try {
        const response = await rt.deps.api.setActivityReaction(entryId, nextReaction, jarId);
        const latest = rt.getState();
        if (
          epoch !== rt.getRequestEpoch() ||
          jarId !== latest.activeJarId ||
          latest.session?.kind !== "ready"
        ) {
          return true;
        }
        rt.setState({
          session: {
            kind: "ready",
            household: {
              ...latest.session.household,
              version: Math.max(latest.session.household.version, response.version),
            },
            profile: latest.session.profile,
          },
          activityItems: latest.activityItems.map((item) =>
            item.entry.id === response.entry.id ? { ...item, entry: response.entry } : item,
          ),
        });
        await rt.persistOfflineCache(jarId);
        return true;
      } catch (error) {
        const latest = rt.getState();
        if (epoch === rt.getRequestEpoch() && jarId === latest.activeJarId) {
          rt.setState({
            errorMessage: errorText(error, "Failed to save reaction."),
            activityItems: latest.activityItems.map((item) =>
              item.entry.id === entryId
                ? { ...item, entry: { ...item.entry, reactions: previousReactions } }
                : item,
            ),
          });
        }
        return false;
      }
    },

    async swapRoles(balanceMode: RoleSwapBalanceMode): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.member === null || snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const member = snapshot.member;
      const epoch = rt.nextEpoch();
      const jarId = snapshot.activeJarId;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null });
      try {
        const response = await rt.deps.api.swapRoles(
          {
            balanceMode,
            resetEntryId: rt.deps.createId(),
            swapEntryId: rt.deps.createId(),
            idempotencyKey: rt.deps.createId(),
          },
          jarId,
        );
        const newActivityItems = await rt.codec.decryptActivityEntries(
          currentKey,
          [...response.entries].reverse(),
          jarId,
        );
        const latest = rt.getState();
        if (epoch !== rt.getRequestEpoch() || jarId !== latest.activeJarId) {
          return true;
        }
        const existingIds = new Set(newActivityItems.map((item) => item.entry.id));
        const mergedActivity = [
          ...newActivityItems,
          ...latest.activityItems.filter((item) => !existingIds.has(item.entry.id)),
        ];

        rt.setState({
          session: { kind: "ready", household: response.household, profile },
          activityItems: mergedActivity,
          undoableAdjustment: null,
        });

        await rt.refreshJarsList(member);
        if (epoch !== rt.getRequestEpoch() || jarId !== rt.getState().activeJarId) {
          return true;
        }

        const [questsDto, shopDto] = await Promise.all([
          rt.deps.api.listQuests(false, jarId),
          rt.deps.api.listShop(rt.currentMemberIsAssigner(response.household.assignerSlot), jarId),
        ]);
        const [quests, rewards, redemptions] = await Promise.all([
          rt.codec.decryptQuests(currentKey, questsDto.quests, jarId),
          rt.codec.decryptRewards(currentKey, shopDto.rewards, jarId),
          rt.codec.decryptRedemptions(currentKey, shopDto.redemptions, jarId),
        ]);
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({ questItems: quests, rewardItems: rewards, redemptionItems: redemptions });
          await rt.persistOfflineCache(jarId);
        }

        rt.push.sendBestEffort(
          currentKey,
          "role_swapped",
          {
            title: "Roles swapped",
            body:
              balanceMode === "reset"
                ? "Roles swapped and balance reset to 0."
                : "Roles swapped with the current balance kept.",
            url: "/",
          },
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to swap roles.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async refreshActivity(): Promise<void> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null || snapshot.isOffline) {
        return;
      }
      const epoch = rt.getRequestEpoch();
      const jarId = snapshot.activeJarId;
      rt.beginActivityLoad();
      try {
        const page = await rt.deps.api.listActivity(30, undefined, jarId);
        const items = await rt.codec.decryptActivityEntries(currentKey, page.entries, jarId);
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({ activityItems: items, activityHasMore: page.hasMore });
        }
      } catch (error) {
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({ errorMessage: errorText(error, "Failed to refresh history.") });
        }
      } finally {
        rt.endActivityLoad();
      }
    },

    async loadMoreActivity(): Promise<void> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (
        snapshot.session?.kind !== "ready" ||
        currentKey === null ||
        snapshot.loadingActivity ||
        snapshot.isOffline
      ) {
        return;
      }
      const lastSeq = snapshot.activityItems[snapshot.activityItems.length - 1]?.entry.seq;
      if (lastSeq === undefined) {
        return;
      }
      const epoch = rt.getRequestEpoch();
      const jarId = snapshot.activeJarId;
      rt.beginActivityLoad();
      try {
        const page = await rt.deps.api.listActivity(30, lastSeq, jarId);
        const items = await rt.codec.decryptActivityEntries(currentKey, page.entries, jarId);
        const latest = rt.getState();
        if (epoch === rt.getRequestEpoch() && jarId === latest.activeJarId) {
          rt.setState({
            activityItems: [...latest.activityItems, ...items],
            activityHasMore: page.hasMore,
          });
        }
      } catch (error) {
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({ errorMessage: errorText(error, "Failed to load more history.") });
        }
      } finally {
        rt.endActivityLoad();
      }
    },

    async saveQuest(questId: string | null, draft: QuestDraftInput): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const epoch = rt.nextEpoch();
      const jarId = snapshot.activeJarId;
      const household = snapshot.session.household;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null });
      try {
        const payload = validateQuestPayload({
          title: draft.title,
          description: draft.description,
        });
        const points = validatePositivePointAmount(draft.points);
        const recurrence = validateRecurrenceSchedule(draft.recurrence);
        const targetId = questId ?? rt.deps.createId();
        const encryptedPayload = await rt.deps.cipher.encryptJson(
          currentKey,
          questPayloadAad(targetId, jarId),
          payload,
        );
        const result =
          questId === null
            ? await rt.deps.api.createQuest(
                {
                  id: targetId,
                  encryptedPayload,
                  points,
                  requiresApproval: draft.requiresApproval,
                  recurrence,
                },
                jarId,
              )
            : await rt.deps.api.updateQuest(
                questId,
                {
                  encryptedPayload,
                  points,
                  requiresApproval: draft.requiresApproval,
                  recurrence,
                },
                jarId,
              );
        if (epoch !== rt.getRequestEpoch() || jarId !== rt.getState().activeJarId) {
          return true;
        }
        rt.setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const questsDto = await rt.deps.api.listQuests(false, jarId);
        const quests = await rt.codec.decryptQuests(currentKey, questsDto.quests, jarId);
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({ questItems: quests });
          await rt.persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to save task.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async archiveQuest(questId: string): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.session?.kind !== "ready") {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const jarId = snapshot.activeJarId;
      const epoch = rt.nextEpoch();
      const household = snapshot.session.household;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null });
      try {
        const result = await rt.deps.api.archiveQuest(questId, jarId);
        const latest = rt.getState();
        if (epoch === rt.getRequestEpoch() && jarId === latest.activeJarId) {
          rt.setState({
            session: {
              kind: "ready",
              household: { ...household, version: result.version },
              profile,
            },
            questItems: latest.questItems.filter((item) => item.quest.id !== questId),
          });
          await rt.persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to archive task.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async completeQuest(item: DecryptedQuestItem, rawNote: string): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.member === null || snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const jarId = snapshot.activeJarId;
      const profile = snapshot.session.profile;
      const actorSlot = rt.effectiveActorSlot();
      let payload: Extract<OfflineMutationPayload, { readonly kind: "complete_quest" }>;
      try {
        const entryId = rt.deps.createId();
        const submissionId = rt.deps.createId();
        const note = validateOptionalNote(rawNote);
        const encryptedNote =
          note === null
            ? null
            : await rt.deps.cipher.encryptJson(
                currentKey,
                questNoteAad(item.quest.id, "pending_note", jarId),
                {
                  note,
                },
              );
        const activityNote = note !== null ? `${item.payload.title}: ${note}` : item.payload.title;
        const encryptedActivityMeta = await rt.deps.cipher.encryptJson(
          currentKey,
          activityMetaAad(entryId, jarId),
          { note: activityNote },
        );
        payload = {
          kind: "complete_quest",
          idempotencyKey: rt.deps.createId(),
          questId: item.quest.id,
          questTitle: item.payload.title,
          points: item.quest.points,
          requiresApproval: item.quest.requiresApproval,
          entryId,
          submissionId,
          encryptedNote,
          encryptedActivityMeta,
          pendingNote: note,
          activityNote,
          actorSlot,
        };
      } catch (error) {
        rt.setState({ errorMessage: errorText(error, "Task update failed.") });
        return false;
      }

      return rt.executeOptimisticMutation({
        payload,
        summary: formatMutationSummary(payload, profile.currencyName),
        fallbackError: "Task update failed.",
        sendOnline: () =>
          rt.deps.api.completeQuest(
            payload.questId,
            {
              entryId: payload.entryId,
              submissionId: payload.submissionId,
              encryptedNote: payload.encryptedNote,
              encryptedActivityMeta: payload.encryptedActivityMeta,
              idempotencyKey: payload.idempotencyKey,
            },
            jarId,
          ),
        async onOnlineSuccess(response, _rollback, key, currentProfile, epoch): Promise<void> {
          rt.setState({
            session: { kind: "ready", household: response.household, profile: currentProfile },
          });
          if (payload.requiresApproval) {
            rt.push.sendBestEffort(
              key,
              "quest_submitted",
              {
                title: "Task waiting for approval",
                body: `${payload.questTitle}, +${payload.points} ${currentProfile.currencyName}`,
                url: "/",
              },
              jarId,
            );
          }
          await rt.syncWorkspaceOrPersistCache(key, response.household.assignerSlot, epoch, jarId);
        },
      });
    },

    async approveQuest(item: DecryptedQuestItem, rawApprovalNote = ""): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.member === null || snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const jarId = snapshot.activeJarId;
      const profile = snapshot.session.profile;
      const actorSlot = rt.effectiveActorSlot();
      let payload: Extract<OfflineMutationPayload, { readonly kind: "approve_quest" }>;
      try {
        const entryId = rt.deps.createId();
        const { note: approvalNote, envelope: encryptedApprovalNote } =
          await rt.codec.encryptOptionalNote(
            currentKey,
            questNoteAad(item.quest.id, "approval_note", jarId),
            rawApprovalNote,
          );
        const activityNote =
          approvalNote !== null
            ? `${item.payload.title}: ${approvalNote}`
            : item.pendingNote !== null
              ? `${item.payload.title}: ${item.pendingNote}`
              : item.payload.title;
        const encryptedActivityMeta = await rt.deps.cipher.encryptJson(
          currentKey,
          activityMetaAad(entryId, jarId),
          { note: activityNote },
        );
        payload = {
          kind: "approve_quest",
          idempotencyKey: rt.deps.createId(),
          questId: item.quest.id,
          questTitle: item.payload.title,
          points: item.quest.points,
          entryId,
          encryptedApprovalNote,
          encryptedActivityMeta,
          approvalNote,
          activityNote,
          actorSlot,
        };
      } catch (error) {
        rt.setState({ errorMessage: errorText(error, "Failed to approve task.") });
        return false;
      }

      return rt.executeOptimisticMutation({
        payload,
        summary: formatMutationSummary(payload, profile.currencyName),
        fallbackError: "Failed to approve task.",
        sendOnline: () =>
          rt.deps.api.approveQuest(
            payload.questId,
            {
              entryId: payload.entryId,
              encryptedApprovalNote: payload.encryptedApprovalNote,
              encryptedActivityMeta: payload.encryptedActivityMeta,
              idempotencyKey: payload.idempotencyKey,
            },
            jarId,
          ),
        async onOnlineSuccess(response, _rollback, key, currentProfile, epoch): Promise<void> {
          rt.setState({
            session: { kind: "ready", household: response.household, profile: currentProfile },
          });
          rt.push.sendBestEffort(
            key,
            "quest_approved",
            {
              title: `${currentProfile.currencyEmoji} +${payload.points} ${currentProfile.currencyName}`,
              body: payload.approvalNote ?? `Approved: ${payload.questTitle}`,
              url: "/",
            },
            jarId,
          );
          await rt.syncWorkspaceOrPersistCache(key, response.household.assignerSlot, epoch, jarId);
        },
      });
    },

    async rejectQuest(item: DecryptedQuestItem, rawNote: string): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const epoch = rt.nextEpoch();
      const jarId = snapshot.activeJarId;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null });
      try {
        const { note, envelope } = await rt.codec.encryptOptionalNote(
          currentKey,
          questNoteAad(item.quest.id, "rejection_note", jarId),
          rawNote,
        );
        const response = await rt.deps.api.rejectQuest(
          item.quest.id,
          {
            encryptedRejectionNote: envelope,
          },
          jarId,
        );
        if (epoch !== rt.getRequestEpoch() || jarId !== rt.getState().activeJarId) {
          return true;
        }
        rt.setState({
          session: { kind: "ready", household: response.household, profile },
        });
        rt.push.sendBestEffort(
          currentKey,
          "quest_rejected",
          {
            title: "Task sent back",
            body: note ?? item.payload.title,
            url: "/",
          },
          jarId,
        );
        await rt.syncWorkspaceData(
          currentKey,
          rt.currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to send task back.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async saveHouseRule(ruleId: string | null, draft: HouseRuleDraftInput): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const epoch = rt.nextEpoch();
      const jarId = snapshot.activeJarId;
      const household = snapshot.session.household;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null });
      try {
        const payload = validateHouseRulePayload({
          title: draft.title,
          detail: draft.detail,
        });
        const defaultBonusPoints =
          draft.defaultBonusPoints === null
            ? null
            : validatePositivePointAmount(draft.defaultBonusPoints);
        const defaultDeductionPoints =
          draft.defaultDeductionPoints === null
            ? null
            : validatePositivePointAmount(draft.defaultDeductionPoints);
        const targetId = ruleId ?? rt.deps.createId();
        const encryptedPayload = await rt.deps.cipher.encryptJson(
          currentKey,
          rulePayloadAad(targetId, jarId),
          payload,
        );
        const result =
          ruleId === null
            ? await rt.deps.api.createHouseRule(
                {
                  id: targetId,
                  encryptedPayload,
                  defaultBonusPoints,
                  defaultDeductionPoints,
                },
                jarId,
              )
            : await rt.deps.api.updateHouseRule(
                ruleId,
                {
                  encryptedPayload,
                  defaultBonusPoints,
                  defaultDeductionPoints,
                },
                jarId,
              );
        if (epoch !== rt.getRequestEpoch() || jarId !== rt.getState().activeJarId) {
          return true;
        }
        rt.setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const rulesDto = await rt.deps.api.listHouseRules(jarId);
        const rules = await rt.codec.decryptHouseRules(currentKey, rulesDto.rules, jarId);
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({ ruleItems: rules });
          await rt.persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to save house rule.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async deleteHouseRule(ruleId: string): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.session?.kind !== "ready" || rt.getRawKey() === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const jarId = snapshot.activeJarId;
      const epoch = rt.nextEpoch();
      const household = snapshot.session.household;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null });
      try {
        const result = await rt.deps.api.deleteHouseRule(ruleId, jarId);
        const latest = rt.getState();
        if (epoch === rt.getRequestEpoch() && jarId === latest.activeJarId) {
          rt.setState({
            session: {
              kind: "ready",
              household: { ...household, version: result.version },
              profile,
            },
            ruleItems: latest.ruleItems.filter((item) => item.rule.id !== ruleId),
          });
          await rt.persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to delete house rule.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async recordRuleBonus(item: DecryptedHouseRuleItem): Promise<boolean> {
      const amount = item.rule.defaultBonusPoints ?? 5;
      return adjustPoints({
        kind: "bonus",
        amount,
        note: item.payload.title,
      });
    },

    async recordRuleSlip(item: DecryptedHouseRuleItem, input: RuleSlipInput): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.session?.kind !== "ready" || rt.getRawKey() === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      let combinedNote: string;
      try {
        const validatedNote = validateOptionalNote(input.note);
        combinedNote = (
          validatedNote !== null ? `${item.payload.title}: ${validatedNote}` : item.payload.title
        ).slice(0, 280);
      } catch (error) {
        rt.setState({ errorMessage: errorText(error, "Failed to record rule slip.") });
        return false;
      }
      return adjustPoints({
        kind: "deduction",
        amount: input.amount,
        note: combinedNote,
      });
    },

    async saveReward(rewardId: string | null, draft: RewardDraftInput): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const epoch = rt.nextEpoch();
      const jarId = snapshot.activeJarId;
      const household = snapshot.session.household;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null });
      try {
        const payload = validateRewardPayload({
          title: draft.title,
          description: draft.description,
        });
        const cost = validatePositivePointAmount(draft.cost);
        const targetId = rewardId ?? rt.deps.createId();
        const encryptedPayload = await rt.deps.cipher.encryptJson(
          currentKey,
          rewardPayloadAad(targetId, jarId),
          payload,
        );
        const result =
          rewardId === null
            ? await rt.deps.api.createReward(
                {
                  id: targetId,
                  encryptedPayload,
                  cost,
                  stockRemaining: draft.stockRemaining,
                  cooldownHours: draft.cooldownHours,
                },
                jarId,
              )
            : await rt.deps.api.updateReward(
                rewardId,
                {
                  encryptedPayload,
                  cost,
                  stockRemaining: draft.stockRemaining,
                  cooldownHours: draft.cooldownHours,
                  active: draft.active,
                },
                jarId,
              );
        if (epoch !== rt.getRequestEpoch() || jarId !== rt.getState().activeJarId) {
          return true;
        }
        rt.setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const shopDto = await rt.deps.api.listShop(
          rt.currentMemberIsAssigner(household.assignerSlot),
          jarId,
        );
        const [rewards, redemptions] = await Promise.all([
          rt.codec.decryptRewards(currentKey, shopDto.rewards, jarId),
          rt.codec.decryptRedemptions(currentKey, shopDto.redemptions, jarId),
        ]);
        if (epoch === rt.getRequestEpoch() && jarId === rt.getState().activeJarId) {
          rt.setState({ rewardItems: rewards, redemptionItems: redemptions });
          await rt.persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to save reward.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async redeemReward(item: DecryptedRewardItem): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.member === null || snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const jarId = snapshot.activeJarId;
      const profile = snapshot.session.profile;
      const actorSlot = rt.effectiveActorSlot();
      let payload: Extract<OfflineMutationPayload, { readonly kind: "redeem_reward" }>;
      try {
        const redemptionId = rt.deps.createId();
        const entryId = rt.deps.createId();
        const encryptedSnapshot = await rt.deps.cipher.encryptJson(
          currentKey,
          redemptionAad(redemptionId, "snapshot", jarId),
          item.payload,
        );
        const encryptedActivityMeta = await rt.deps.cipher.encryptJson(
          currentKey,
          activityMetaAad(entryId, jarId),
          { note: item.payload.title },
        );
        payload = {
          kind: "redeem_reward",
          idempotencyKey: rt.deps.createId(),
          rewardId: item.reward.id,
          cost: item.reward.cost,
          redemptionId,
          entryId,
          encryptedSnapshot,
          encryptedActivityMeta,
          rewardSnapshot: item.payload,
          actorSlot,
        };
      } catch (error) {
        rt.setState({ errorMessage: errorText(error, "Failed to redeem reward.") });
        return false;
      }

      return rt.executeOptimisticMutation({
        payload,
        summary: formatMutationSummary(payload, profile.currencyName),
        fallbackError: "Failed to redeem reward.",
        sendOnline: () =>
          rt.deps.api.redeemReward(
            payload.rewardId,
            {
              redemptionId: payload.redemptionId,
              entryId: payload.entryId,
              encryptedSnapshot: payload.encryptedSnapshot,
              encryptedActivityMeta: payload.encryptedActivityMeta,
              idempotencyKey: payload.idempotencyKey,
            },
            jarId,
          ),
        async onOnlineSuccess(response, _rollback, key, currentProfile, epoch): Promise<void> {
          rt.setState({
            session: { kind: "ready", household: response.household, profile: currentProfile },
          });
          rt.push.sendBestEffort(
            key,
            "reward_redeemed",
            {
              title: "Reward redeemed",
              body: `${payload.rewardSnapshot.title}, -${payload.cost} ${currentProfile.currencyName}`,
              url: "/",
            },
            jarId,
          );
          await rt.syncWorkspaceOrPersistCache(key, response.household.assignerSlot, epoch, jarId);
        },
      });
    },

    async fulfillRedemption(item: DecryptedRedemptionItem, rawNote: string): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const epoch = rt.nextEpoch();
      const jarId = snapshot.activeJarId;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null });
      try {
        const { note, envelope } = await rt.codec.encryptOptionalNote(
          currentKey,
          redemptionAad(item.redemption.id, "resolved_note", jarId),
          rawNote,
        );
        const response = await rt.deps.api.fulfillRedemption(
          item.redemption.id,
          {
            encryptedResolvedNote: envelope,
            idempotencyKey: rt.deps.createId(),
          },
          jarId,
        );
        if (epoch !== rt.getRequestEpoch() || jarId !== rt.getState().activeJarId) {
          return true;
        }
        rt.setState({
          session: { kind: "ready", household: response.household, profile },
        });
        rt.push.sendBestEffort(
          currentKey,
          "reward_fulfilled",
          {
            title: "Reward delivered",
            body: note ?? item.snapshot.title,
            url: "/",
          },
          jarId,
        );
        await rt.syncWorkspaceData(
          currentKey,
          rt.currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to mark reward delivered.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async refundRedemption(item: DecryptedRedemptionItem, rawNote: string): Promise<boolean> {
      const snapshot = rt.getState();
      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      const epoch = rt.nextEpoch();
      const jarId = snapshot.activeJarId;
      const profile = snapshot.session.profile;
      rt.beginBusy({ errorMessage: null });
      try {
        const entryId = rt.deps.createId();
        const { note, envelope } = await rt.codec.encryptOptionalNote(
          currentKey,
          redemptionAad(item.redemption.id, "resolved_note", jarId),
          rawNote,
        );
        const activityNote =
          note !== null
            ? `Refund for ${item.snapshot.title}: ${note}`
            : `Refund: ${item.snapshot.title}`;
        const encryptedActivityMeta = await rt.deps.cipher.encryptJson(
          currentKey,
          activityMetaAad(entryId, jarId),
          { note: activityNote },
        );
        const response = await rt.deps.api.refundRedemption(
          item.redemption.id,
          {
            entryId,
            encryptedResolvedNote: envelope,
            encryptedActivityMeta,
            idempotencyKey: rt.deps.createId(),
          },
          jarId,
        );
        if (epoch !== rt.getRequestEpoch() || jarId !== rt.getState().activeJarId) {
          return true;
        }
        rt.setState({
          session: { kind: "ready", household: response.household, profile },
        });
        await rt.syncWorkspaceData(
          currentKey,
          rt.currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to refund redemption.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async saveCustomTheme(input: SaveCustomThemeInput): Promise<boolean> {
      if (!rt.guardNotPreviewing()) {
        return false;
      }
      rt.setState({ errorMessage: null, savedNotice: null });
      let validated;
      try {
        validated = validateCustomThemePayload(input.payload);
      } catch (error) {
        rt.setState({ errorMessage: errorText(error, "Theme details are invalid.") });
        return false;
      }

      const previousScope = input.previousScope ?? (input.id !== null ? input.scope : undefined);
      const snapshot = rt.getState();

      if (input.scope === "local") {
        const isMovingFromHousehold = input.id !== null && previousScope === "household";
        if (isMovingFromHousehold) {
          if (snapshot.session?.kind !== "ready" || rt.getRawKey() === null) {
            return false;
          }
          if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
            rt.setState({
              errorMessage:
                "Moving a household theme to this device requires an internet connection.",
            });
            return false;
          }
        }

        const now = rt.nowFn();
        const targetId = input.id ?? rt.deps.createId();
        const existingLocal = snapshot.localCustomThemes.find((item) => item.id === targetId);
        if (
          existingLocal === undefined &&
          snapshot.localCustomThemes.length >= MAX_LOCAL_CUSTOM_THEMES
        ) {
          rt.setState({
            errorMessage: `This device can store at most ${MAX_LOCAL_CUSTOM_THEMES} local themes.`,
          });
          return false;
        }

        let nextShared = snapshot.sharedCustomThemes;
        let nextSession = snapshot.session;
        const moveJarId = snapshot.activeJarId;

        if (isMovingFromHousehold && snapshot.session?.kind === "ready") {
          if (!rt.guardNotArchived()) {
            return false;
          }
          const movingId = input.id;
          const household = snapshot.session.household;
          const profile = snapshot.session.profile;
          const moveEpoch = rt.nextEpoch();
          rt.beginBusy({ errorMessage: null });
          try {
            const deleted = await rt.deps.api.deleteCustomTheme(
              movingId,
              rt.deps.createId(),
              moveJarId,
            );
            const latest = rt.getState();
            if (moveEpoch !== rt.getRequestEpoch() || moveJarId !== latest.activeJarId) {
              return true;
            }
            nextShared = latest.sharedCustomThemes.filter((item) => item.id !== movingId);
            nextSession = {
              kind: "ready",
              household: { ...household, version: deleted.version },
              profile,
            };
          } catch (error) {
            if (moveEpoch === rt.getRequestEpoch()) {
              rt.setState({
                errorMessage: errorText(error, "Failed to move theme to this device."),
              });
            }
            return false;
          } finally {
            rt.endBusy();
          }
        }

        const savedLocal: SavedCustomTheme = {
          id: targetId,
          scope: "local",
          payload: validated,
          createdBy: null,
          createdAt: existingLocal?.createdAt ?? now,
          updatedAt: now,
        };
        const latestLocal = rt.getState().localCustomThemes;
        const nextLocal: readonly SavedCustomTheme[] =
          existingLocal !== undefined
            ? latestLocal.map((item) => (item.id === targetId ? savedLocal : item))
            : [...latestLocal, savedLocal];

        const selection: ActiveThemeSelection = {
          kind: "custom",
          scope: "local",
          themeId: targetId,
        };
        rt.deps.themeStore.saveLocalThemes(nextLocal);
        rt.deps.themeStore.saveSelection(selection);
        rt.deps.themeStore.applyDefinition(validated.definition);

        rt.setState({
          session: nextSession,
          localCustomThemes: nextLocal,
          sharedCustomThemes: nextShared,
          activeThemeSelection: selection,
          resolvedTheme: validated.definition,
          theme: themePreferenceFromSelection(selection, validated.definition),
          savedNotice: "Theme saved.",
        });
        await rt.persistOfflineCache(moveJarId);
        return true;
      }

      const currentKey = rt.getRawKey();
      if (snapshot.session?.kind !== "ready" || currentKey === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Saving a household theme requires an internet connection." });
        return false;
      }

      const jarId = snapshot.activeJarId;
      const household = snapshot.session.household;
      const profile = snapshot.session.profile;
      const isMovingFromLocal = input.id !== null && previousScope === "local";
      const isUpdateOnServer = input.id !== null && !isMovingFromLocal;
      const targetId = isUpdateOnServer ? input.id : rt.deps.createId();

      const epoch = rt.nextEpoch();
      rt.beginBusy({ errorMessage: null });
      try {
        const encryptedPayload = await rt.deps.cipher.encryptJson(
          currentKey,
          themePayloadAad(targetId, jarId),
          validated,
        );
        const result = isUpdateOnServer
          ? await rt.deps.api.updateCustomTheme(
              targetId,
              {
                encryptedPayload,
                idempotencyKey: rt.deps.createId(),
              },
              jarId,
            )
          : await rt.deps.api.createCustomTheme(
              {
                id: targetId,
                encryptedPayload,
                idempotencyKey: rt.deps.createId(),
              },
              jarId,
            );
        const latest = rt.getState();
        if (epoch !== rt.getRequestEpoch() || jarId !== latest.activeJarId) {
          return true;
        }

        const savedShared: SavedCustomTheme = {
          id: result.theme.id,
          scope: "household",
          payload: validated,
          createdBy: result.theme.createdBy,
          createdAt: result.theme.createdAt,
          updatedAt: result.theme.updatedAt,
        };

        const existsInShared = latest.sharedCustomThemes.some((item) => item.id === savedShared.id);
        const nextShared: readonly SavedCustomTheme[] = existsInShared
          ? latest.sharedCustomThemes.map((item) =>
              item.id === savedShared.id ? savedShared : item,
            )
          : [...latest.sharedCustomThemes, savedShared];

        let nextLocal = latest.localCustomThemes;
        if (isMovingFromLocal) {
          const movedLocalId = input.id;
          nextLocal = latest.localCustomThemes.filter((item) => item.id !== movedLocalId);
          rt.deps.themeStore.saveLocalThemes(nextLocal);
        }

        const selection: ActiveThemeSelection = {
          kind: "custom",
          scope: "household",
          themeId: savedShared.id,
        };
        rt.deps.themeStore.saveSelection(selection);
        rt.deps.themeStore.applyDefinition(validated.definition);

        rt.setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
          localCustomThemes: nextLocal,
          sharedCustomThemes: nextShared,
          activeThemeSelection: selection,
          resolvedTheme: validated.definition,
          theme: themePreferenceFromSelection(selection, validated.definition),
          savedNotice: "Theme saved.",
        });
        await rt.persistOfflineCache(jarId);
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to save custom theme.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async deleteCustomTheme(scope: CustomThemeScope, themeId: string): Promise<boolean> {
      if (!rt.guardNotPreviewing()) {
        return false;
      }
      rt.setState({ errorMessage: null, savedNotice: null });
      const snapshot = rt.getState();

      if (scope === "local") {
        const nextLocal = snapshot.localCustomThemes.filter((item) => item.id !== themeId);
        rt.deps.themeStore.saveLocalThemes(nextLocal);
        const themePatch = rt.applyReconciledTheme(
          snapshot.activeThemeSelection,
          nextLocal,
          snapshot.sharedCustomThemes,
        );
        rt.setState({
          localCustomThemes: nextLocal,
          ...themePatch,
        });
        await rt.persistOfflineCache();
        return true;
      }

      if (snapshot.session?.kind !== "ready" || rt.getRawKey() === null) {
        return false;
      }
      if (!rt.guardNotArchived()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({
          errorMessage: "Deleting a household theme requires an internet connection.",
        });
        return false;
      }

      const jarId = snapshot.activeJarId;
      const household = snapshot.session.household;
      const profile = snapshot.session.profile;
      const epoch = rt.nextEpoch();
      rt.beginBusy({ errorMessage: null });
      try {
        const result = await rt.deps.api.deleteCustomTheme(themeId, rt.deps.createId(), jarId);
        const latest = rt.getState();
        if (epoch !== rt.getRequestEpoch() || jarId !== latest.activeJarId) {
          return true;
        }
        const nextShared = latest.sharedCustomThemes.filter((item) => item.id !== themeId);
        const themePatch = rt.applyReconciledTheme(
          latest.activeThemeSelection,
          latest.localCustomThemes,
          nextShared,
        );
        rt.setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
          sharedCustomThemes: nextShared,
          ...themePatch,
        });
        await rt.persistOfflineCache(jarId);
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to delete custom theme.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },
  };
}
