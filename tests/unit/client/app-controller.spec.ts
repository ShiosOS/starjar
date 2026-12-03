import { describe, expect, it } from "vitest";
import { createWebCryptoCipher } from "../../../src/client/adapters/web-crypto-cipher";
import {
  createAppController,
  type AppController,
} from "../../../src/client/application/app-controller";
import {
  ApiHttpError,
  type ActivityPageDto,
  type CacheMaintenancePort,
  type ClientApiPort,
  type DiscreetPreferencesPort,
  type HouseholdStateDto,
  type KeyStorePort,
  type LiveSyncCallbacks,
  type LiveSyncEvent,
  type LiveSyncPort,
  type OfflineCachePort,
  type OfflineQueuePort,
  type OfflineWorkspaceSnapshot,
  type OnlineStatusPort,
  type PlatformInfoPort,
  type PrivacyLockPort,
  type QrCodeGeneratorPort,
  type QueuedOfflineMutation,
  type SyncStateDto,
  type SyncWorkspaceOptions,
  type ThemePreferencesPort,
} from "../../../src/client/application/ports";
import { createPrivacyLockService } from "../../../src/client/application/privacy-lock-service";
import { pushPayloadAad } from "../../../src/client/application/workspace-codec";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import type { ActivityEntry } from "../../../src/shared/domain/activity/activity-entry";
import {
  DEFAULT_PRIVACY_LOCK_CONFIG,
  DEFAULT_THEME_PREFERENCE,
  deriveGuidedThemePalette,
  resolveBuiltInThemeDefinition,
  type ActiveThemeSelection,
  type PrivacyLockConfig,
  type SavedCustomTheme,
  type ThemeDefinition,
  type ThemePreference,
} from "../../../src/shared/domain/device/device-preferences";
import {
  DEFAULT_HOUSEHOLD_PROFILE,
  type HouseholdSnapshot,
} from "../../../src/shared/domain/household/household";
import type {
  AuthenticatedMember,
  MemberSlot,
} from "../../../src/shared/domain/household/member-slot";
import {
  DEFAULT_DISCREET_CONFIG,
  type DiscreetModeConfig,
  type NotificationEventType,
  type PushSubscriptionRecord,
} from "../../../src/shared/domain/notifications/notification-event";
import type { MakeupSnapshot } from "../../../src/shared/domain/makeups/makeup";
import type { QuestSnapshot } from "../../../src/shared/domain/quests/quest";
import type { RedemptionSnapshot } from "../../../src/shared/domain/rewards/redemption";
import type { RewardSnapshot } from "../../../src/shared/domain/rewards/reward";
import type { HouseRuleSnapshot } from "../../../src/shared/domain/rules/house-rule";
import type { CustomThemeSnapshot } from "../../../src/shared/domain/themes/custom-theme";
import {
  PRIMARY_JAR_ID,
  type InstanceMember,
  type JarMember,
  type JarSnapshot,
  type JarSummary,
} from "../../../src/shared/domain/jars/jar";
import type { JarSyncStateDto } from "../../../src/shared/contracts/wire-schemas";

interface FakeBackend {
  member: AuthenticatedMember;
  household: HouseholdSnapshot | null;
  activity: ActivityEntry[];
  quests: QuestSnapshot[];
  rules: HouseRuleSnapshot[];
  makeups: MakeupSnapshot[];
  rewards: RewardSnapshot[];
  redemptions: RedemptionSnapshot[];
  themes: CustomThemeSnapshot[];
  pushSubscriptions: PushSubscriptionRecord[];
  notifiedEvents: NotificationEventType[];
  syncWorkspaceCalls: number;
  listActivityCalls: number;
  listQuestsCalls: number;
  listHouseRulesCalls: number;
  listMakeupsCalls: number;
  listShopCalls: number;
  syncWorkspaceDelay: (() => Promise<void>) | null;
  adjustPointsHook: ((idempotencyKey: string) => Promise<void> | void) | null;
  completeQuestHook: ((questId: string, idempotencyKey: string) => Promise<void> | void) | null;
  approveQuestHook: ((questId: string, idempotencyKey: string) => Promise<void> | void) | null;
  redeemRewardHook: ((rewardId: string, idempotencyKey: string) => Promise<void> | void) | null;
  replayedIdempotencyKeys: string[];
  seenIdempotencyKeys: Set<string>;
}

function createTestHarness(
  options: {
    readonly sharedBackend?: FakeBackend;
    readonly initialSlot?: MemberSlot;
    readonly initialSelection?: ActiveThemeSelection;
    readonly initialLocalThemes?: readonly SavedCustomTheme[];
  } = {},
) {
  const cipher = createWebCryptoCipher();
  const keys = new Map<string, Uint8Array>();
  const offlineSnapshots = new Map<string, OfflineWorkspaceSnapshot>();
  const queuedMutations = new Map<string, readonly QueuedOfflineMutation[]>();
  const clearedCacheScopes: string[] = [];
  let lastMember: AuthenticatedMember | null = null;
  let lastActiveJarId: string | null = null;
  let online = true;
  let onlineListener: ((nextOnline: boolean) => void) | null = null;
  let liveCallbacks: LiveSyncCallbacks | null = null;
  let currentTheme: ThemePreference = DEFAULT_THEME_PREFERENCE;
  let activeSelection: ActiveThemeSelection = options.initialSelection ?? {
    kind: "builtin",
    preset: DEFAULT_THEME_PREFERENCE.preset,
    mode: DEFAULT_THEME_PREFERENCE.mode,
  };
  let localThemes: readonly SavedCustomTheme[] = options.initialLocalThemes ?? [];
  const appliedDefinitions: ThemeDefinition[] = [];
  const savedSelections: ActiveThemeSelection[] = [];
  let lockConfig: PrivacyLockConfig = DEFAULT_PRIVACY_LOCK_CONFIG;
  let discreetConfig: DiscreetModeConfig = DEFAULT_DISCREET_CONFIG;
  let idCounter = 0;
  let seqCounter = 0;
  let nowMs = 1_700_000_000_000;
  let deviceSlot: MemberSlot = options.initialSlot ?? "member_a";

  const backend: FakeBackend = options.sharedBackend ?? {
    member: { slot: deviceSlot, devMode: true },
    household: null,
    activity: [],
    quests: [],
    rules: [],
    makeups: [],
    rewards: [],
    redemptions: [],
    themes: [],
    pushSubscriptions: [],
    notifiedEvents: [],
    syncWorkspaceCalls: 0,
    listActivityCalls: 0,
    listQuestsCalls: 0,
    listHouseRulesCalls: 0,
    listMakeupsCalls: 0,
    listShopCalls: 0,
    syncWorkspaceDelay: null,
    adjustPointsHook: null,
    completeQuestHook: null,
    approveQuestHook: null,
    redeemRewardHook: null,
    replayedIdempotencyKeys: [],
    seenIdempotencyKeys: new Set<string>(),
  };

  function nextId(): string {
    idCounter += 1;
    return `id-${idCounter}`;
  }

  function bumpHousehold(
    mutate: (current: HouseholdSnapshot) => Partial<HouseholdSnapshot>,
  ): HouseholdSnapshot {
    if (backend.household === null) {
      throw new Error("Household not initialized");
    }
    nowMs += 1000;
    backend.household = {
      ...backend.household,
      ...mutate(backend.household),
      version: backend.household.version + 1,
      updatedAt: nowMs,
    };
    return backend.household;
  }

  const api: ClientApiPort = {
    getDevMemberOverride(): MemberSlot {
      return options.sharedBackend !== undefined ? deviceSlot : backend.member.slot;
    },
    setDevMemberOverride(slot: MemberSlot): void {
      deviceSlot = slot;
      if (options.sharedBackend === undefined) {
        backend.member = { slot, devMode: true };
      }
    },
    getCurrentMember(): Promise<AuthenticatedMember> {
      return Promise.resolve(
        options.sharedBackend !== undefined ? { slot: deviceSlot, devMode: true } : backend.member,
      );
    },
    listMembers() {
      return Promise.resolve({ members: [] });
    },
    inviteMember() {
      return Promise.reject(new Error("Not implemented in single-Jar harness"));
    },
    updateMemberPermissions() {
      return Promise.reject(new Error("Not implemented in single-Jar harness"));
    },
    revokeMember() {
      return Promise.reject(new Error("Not implemented in single-Jar harness"));
    },
    listJars() {
      return Promise.resolve({ jars: [] });
    },
    createJar() {
      return Promise.reject(new Error("Not implemented in single-Jar harness"));
    },
    archiveJar() {
      return Promise.reject(new Error("Not implemented in single-Jar harness"));
    },
    deleteJar() {
      return Promise.reject(new Error("Not implemented in single-Jar harness"));
    },
    addJarMember() {
      return Promise.reject(new Error("Not implemented in single-Jar harness"));
    },
    removeJarMember() {
      return Promise.reject(new Error("Not implemented in single-Jar harness"));
    },
    syncJarWorkspace() {
      return Promise.reject(new Error("Not implemented in single-Jar harness"));
    },
    async syncWorkspace(options: SyncWorkspaceOptions = {}): Promise<SyncStateDto> {
      backend.syncWorkspaceCalls += 1;
      if (backend.syncWorkspaceDelay !== null) {
        const delay = backend.syncWorkspaceDelay;
        backend.syncWorkspaceDelay = null;
        await delay();
      }
      if (backend.household === null) {
        return { initialized: false };
      }
      const includeArchived = options.includeArchivedQuests === true;
      const includeCleared = options.includeClearedMakeups === true;
      const includeInactive = options.includeInactiveRewards === true;
      const activityLimit = options.activityLimit ?? 30;
      const quests = includeArchived
        ? backend.quests
        : backend.quests.filter((q) => q.status !== "archived");
      const makeups = includeCleared
        ? backend.makeups
        : backend.makeups.filter((m) => m.status !== "cleared");
      const rewards = includeInactive ? backend.rewards : backend.rewards.filter((r) => r.active);
      return {
        initialized: true,
        household: backend.household,
        quests: [...quests],
        rules: [...backend.rules],
        makeups: [...makeups],
        rewards: [...rewards],
        redemptions: [...backend.redemptions],
        themes: [...backend.themes],
        activity: {
          entries: backend.activity.slice(0, activityLimit),
          hasMore: backend.activity.length > activityLimit,
        },
      };
    },
    initializeHousehold(req): Promise<HouseholdStateDto> {
      nowMs += 1000;
      backend.household = {
        assignerSlot: req.assignerSlot,
        balance: 0,
        keyFingerprint: req.keyFingerprint,
        encryptedProfile: req.encryptedProfile,
        timezone: req.timezone,
        pausedAt: null,
        pinnedRewardId: null,
        version: 1,
        updatedAt: nowMs,
      };
      return Promise.resolve({ initialized: true, household: backend.household });
    },
    updateHouseholdProfile(req): Promise<HouseholdStateDto> {
      const next = bumpHousehold((current) => ({
        encryptedProfile: req.encryptedProfile,
        timezone: req.timezone ?? current.timezone,
      }));
      return Promise.resolve({ initialized: true, household: next });
    },
    setPauseMode(paused): Promise<HouseholdStateDto> {
      if (backend.household === null) {
        throw new Error("Household not initialized");
      }
      if (backend.member.slot !== backend.household.assignerSlot) {
        return Promise.reject(
          new ApiHttpError(
            "Only the current Assigner can perform this action.",
            403,
            "UNAUTHORIZED_ROLE",
          ),
        );
      }
      const wasPaused = backend.household.pausedAt !== null;
      const next = bumpHousehold(() => ({
        pausedAt: paused ? nowMs + 1000 : null,
      }));
      if (wasPaused && !paused) {
        backend.quests = backend.quests.map((quest) =>
          quest.status === "completed" && quest.recurrence.type !== "none"
            ? { ...quest, status: "open", currentCycleKey: "2026-01-10", updatedAt: nowMs }
            : quest,
        );
      }
      return Promise.resolve({ initialized: true, household: next });
    },
    setPinnedReward(rewardId): Promise<HouseholdStateDto> {
      if (backend.household === null) {
        throw new Error("Household not initialized");
      }
      if (rewardId !== null) {
        const reward = backend.rewards.find((r) => r.id === rewardId && r.active);
        if (reward === undefined) {
          return Promise.reject(
            new ApiHttpError(
              "Pinned reward must be an active reward.",
              409,
              "INVALID_STATE_TRANSITION",
            ),
          );
        }
      }
      const next = bumpHousehold(() => ({ pinnedRewardId: rewardId }));
      return Promise.resolve({ initialized: true, household: next });
    },
    swapRoles(req) {
      if (backend.household === null) {
        throw new Error("Household not initialized");
      }
      const nextAssigner: MemberSlot =
        backend.household.assignerSlot === "member_a" ? "member_b" : "member_a";
      const entries: ActivityEntry[] = [];
      let balance = backend.household.balance;
      if (req.balanceMode === "reset" && balance !== 0) {
        seqCounter += 1;
        const delta = -balance;
        balance = 0;
        const resetEntry: ActivityEntry = {
          seq: seqCounter,
          id: req.resetEntryId,
          entryType: "balance_reset",
          delta,
          balanceAfter: 0,
          actorSlot: backend.member.slot,
          refId: null,
          encryptedMeta: null,
          createdAt: nowMs + 1000,
          reactions: [],
        };
        backend.activity.unshift(resetEntry);
        entries.push(resetEntry);
      }
      seqCounter += 1;
      const swapEntry: ActivityEntry = {
        seq: seqCounter,
        id: req.swapEntryId,
        entryType: "role_swapped",
        delta: 0,
        balanceAfter: balance,
        actorSlot: backend.member.slot,
        refId: null,
        encryptedMeta: null,
        createdAt: nowMs + 1000,
        reactions: [],
      };
      backend.activity.unshift(swapEntry);
      entries.push(swapEntry);
      const next = bumpHousehold(() => ({
        assignerSlot: nextAssigner,
        balance,
      }));
      return Promise.resolve({ household: next, entries });
    },
    async adjustPoints(req) {
      if (backend.adjustPointsHook !== null) {
        await backend.adjustPointsHook(req.idempotencyKey);
      }
      backend.replayedIdempotencyKeys.push(req.idempotencyKey);
      if (backend.household === null) {
        throw new Error("Household not initialized");
      }
      const existingEntry = backend.activity.find((item) => item.id === req.entryId);
      if (backend.seenIdempotencyKeys.has(req.idempotencyKey) && existingEntry !== undefined) {
        return { household: backend.household, entry: existingEntry };
      }
      backend.seenIdempotencyKeys.add(req.idempotencyKey);
      const delta = req.kind === "bonus" ? req.amount : -req.amount;
      const nextBalance = backend.household.balance + delta;
      seqCounter += 1;
      const entry: ActivityEntry = {
        seq: seqCounter,
        id: req.entryId,
        entryType: req.kind === "bonus" ? "bonus_awarded" : "points_deducted",
        delta,
        balanceAfter: nextBalance,
        actorSlot: backend.member.slot,
        refId: null,
        encryptedMeta: req.encryptedMeta,
        createdAt: nowMs + 1000,
        reactions: [],
      };
      backend.activity.unshift(entry);
      const next = bumpHousehold(() => ({ balance: nextBalance }));
      return { household: next, entry };
    },
    reversePointAdjustment(targetEntryId, req) {
      backend.replayedIdempotencyKeys.push(req.idempotencyKey);
      if (backend.household === null) {
        throw new Error("Household not initialized");
      }
      if (backend.member.slot !== backend.household.assignerSlot) {
        return Promise.reject(
          new ApiHttpError(
            "Only the current Assigner can perform this action.",
            403,
            "UNAUTHORIZED_ROLE",
          ),
        );
      }
      const existingReversal = backend.activity.find((item) => item.refId === targetEntryId);
      if (backend.seenIdempotencyKeys.has(req.idempotencyKey) && existingReversal !== undefined) {
        return Promise.resolve({ household: backend.household, entry: existingReversal });
      }
      const target = backend.activity.find((item) => item.id === targetEntryId);
      if (
        target === undefined ||
        (target.entryType !== "bonus_awarded" && target.entryType !== "points_deducted")
      ) {
        return Promise.reject(
          new ApiHttpError(
            "Only bonus or deduction entries can be reversed.",
            409,
            "INVALID_STATE_TRANSITION",
          ),
        );
      }
      if (target.refId !== null || existingReversal !== undefined) {
        return Promise.reject(
          new ApiHttpError(
            "This adjustment has already been reversed.",
            409,
            "INVALID_STATE_TRANSITION",
          ),
        );
      }
      backend.seenIdempotencyKeys.add(req.idempotencyKey);
      const delta = -target.delta;
      const nextBalance = backend.household.balance + delta;
      seqCounter += 1;
      const entry: ActivityEntry = {
        seq: seqCounter,
        id: req.entryId,
        entryType: target.entryType === "bonus_awarded" ? "points_deducted" : "bonus_awarded",
        delta,
        balanceAfter: nextBalance,
        actorSlot: backend.member.slot,
        refId: target.id,
        encryptedMeta: req.encryptedMeta,
        createdAt: nowMs + 1000,
        reactions: [],
      };
      backend.activity.unshift(entry);
      const next = bumpHousehold(() => ({ balance: nextBalance }));
      return Promise.resolve({ household: next, entry });
    },
    setActivityReaction(entryId, reaction) {
      if (backend.household === null) {
        throw new Error("Household not initialized");
      }
      const idx = backend.activity.findIndex((item) => item.id === entryId);
      const existing = backend.activity[idx];
      if (existing === undefined) {
        return Promise.reject(
          new ApiHttpError("Activity entry not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const next = bumpHousehold(() => ({}));
      const withoutMine = existing.reactions.filter((r) => r.memberSlot !== backend.member.slot);
      const nextReactions =
        reaction === null
          ? withoutMine
          : [...withoutMine, { memberSlot: backend.member.slot, reaction, updatedAt: nowMs }];
      const updated: ActivityEntry = { ...existing, reactions: nextReactions };
      backend.activity[idx] = updated;
      return Promise.resolve({ entry: updated, version: next.version });
    },
    listActivity(limit = 30, beforeSeq?: number): Promise<ActivityPageDto> {
      backend.listActivityCalls += 1;
      const filtered =
        beforeSeq === undefined
          ? backend.activity
          : backend.activity.filter((entry) => entry.seq < beforeSeq);
      return Promise.resolve({
        entries: filtered.slice(0, limit),
        hasMore: filtered.length > limit,
      });
    },
    listQuests(includeArchived = false) {
      backend.listQuestsCalls += 1;
      const quests = includeArchived
        ? backend.quests
        : backend.quests.filter((q) => q.status !== "archived");
      return Promise.resolve({ quests: [...quests] });
    },
    createQuest(req) {
      const next = bumpHousehold(() => ({}));
      const quest: QuestSnapshot = {
        id: req.id,
        encryptedPayload: req.encryptedPayload,
        points: req.points,
        requiresApproval: req.requiresApproval,
        recurrence: req.recurrence,
        status: "open",
        currentCycleKey: "2026-11-30",
        streakCount: 0,
        lastCompletedCycle: null,
        pendingSubmissionId: null,
        pendingNoteEnc: null,
        lastRejectionNoteEnc: null,
        lastApprovalNoteEnc: null,
        sortOrder: backend.quests.length,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      backend.quests.push(quest);
      return Promise.resolve({ quest, version: next.version });
    },
    updateQuest(questId, req) {
      const next = bumpHousehold(() => ({}));
      const idx = backend.quests.findIndex((q) => q.id === questId);
      const existing = backend.quests[idx];
      if (existing === undefined) {
        throw new Error("Quest not found");
      }
      const updated: QuestSnapshot = {
        ...existing,
        encryptedPayload: req.encryptedPayload,
        points: req.points,
        requiresApproval: req.requiresApproval,
        recurrence: req.recurrence,
        updatedAt: nowMs,
      };
      backend.quests[idx] = updated;
      return Promise.resolve({ quest: updated, version: next.version });
    },
    archiveQuest(questId) {
      const next = bumpHousehold(() => ({}));
      const idx = backend.quests.findIndex((q) => q.id === questId);
      const existing = backend.quests[idx];
      if (existing === undefined) {
        throw new Error("Quest not found");
      }
      const archived: QuestSnapshot = {
        ...existing,
        status: "archived",
        lastApprovalNoteEnc: null,
        updatedAt: nowMs,
      };
      backend.quests[idx] = archived;
      return Promise.resolve({ quest: archived, version: next.version });
    },
    async completeQuest(questId, req) {
      if (backend.completeQuestHook !== null) {
        await backend.completeQuestHook(questId, req.idempotencyKey);
      }
      backend.replayedIdempotencyKeys.push(req.idempotencyKey);
      const idx = backend.quests.findIndex((q) => q.id === questId);
      const existing = backend.quests[idx];
      if (existing === undefined || backend.household === null) {
        throw new Error("Quest not found");
      }
      if (existing.requiresApproval) {
        const pending: QuestSnapshot = {
          ...existing,
          status: "pending_approval",
          pendingSubmissionId: req.submissionId,
          pendingNoteEnc: req.encryptedNote,
          lastApprovalNoteEnc: null,
          updatedAt: nowMs + 1000,
        };
        backend.quests[idx] = pending;
        const next = bumpHousehold(() => ({}));
        return { household: next, quest: pending, entry: null };
      }
      const nextBalance = backend.household.balance + existing.points;
      seqCounter += 1;
      const entry: ActivityEntry = {
        seq: seqCounter,
        id: req.entryId,
        entryType: "quest_completed",
        delta: existing.points,
        balanceAfter: nextBalance,
        actorSlot: backend.member.slot,
        refId: questId,
        encryptedMeta: req.encryptedActivityMeta,
        createdAt: nowMs + 1000,
        reactions: [],
      };
      backend.activity.unshift(entry);
      const done: QuestSnapshot = {
        ...existing,
        status: "completed",
        streakCount: existing.streakCount + 1,
        lastCompletedCycle: existing.currentCycleKey,
        lastApprovalNoteEnc: null,
        updatedAt: nowMs + 1000,
      };
      backend.quests[idx] = done;
      const next = bumpHousehold(() => ({ balance: nextBalance }));
      return { household: next, quest: done, entry };
    },
    async approveQuest(questId, req) {
      if (backend.approveQuestHook !== null) {
        await backend.approveQuestHook(questId, req.idempotencyKey);
      }
      backend.replayedIdempotencyKeys.push(req.idempotencyKey);
      const idx = backend.quests.findIndex((q) => q.id === questId);
      const existing = backend.quests[idx];
      if (existing === undefined || backend.household === null) {
        throw new Error("Quest not found");
      }
      const nextBalance = backend.household.balance + existing.points;
      seqCounter += 1;
      const entry: ActivityEntry = {
        seq: seqCounter,
        id: req.entryId,
        entryType: "quest_approved",
        delta: existing.points,
        balanceAfter: nextBalance,
        actorSlot: backend.member.slot,
        refId: questId,
        encryptedMeta: req.encryptedActivityMeta,
        createdAt: nowMs + 1000,
        reactions: [],
      };
      backend.activity.unshift(entry);
      const done: QuestSnapshot = {
        ...existing,
        status: "completed",
        streakCount: existing.streakCount + 1,
        pendingSubmissionId: null,
        pendingNoteEnc: null,
        lastApprovalNoteEnc: req.encryptedApprovalNote ?? null,
        updatedAt: nowMs + 1000,
      };
      backend.quests[idx] = done;
      const next = bumpHousehold(() => ({ balance: nextBalance }));
      return { household: next, quest: done, entry };
    },
    rejectQuest(questId, req) {
      const idx = backend.quests.findIndex((q) => q.id === questId);
      const existing = backend.quests[idx];
      if (existing === undefined) {
        throw new Error("Quest not found");
      }
      const rejected: QuestSnapshot = {
        ...existing,
        status: "open",
        pendingSubmissionId: null,
        pendingNoteEnc: null,
        lastRejectionNoteEnc: req.encryptedRejectionNote,
        updatedAt: nowMs + 1000,
      };
      backend.quests[idx] = rejected;
      const next = bumpHousehold(() => ({}));
      return Promise.resolve({ household: next, quest: rejected, entry: null });
    },
    listHouseRules() {
      backend.listHouseRulesCalls += 1;
      return Promise.resolve({ rules: [...backend.rules] });
    },
    createHouseRule(req) {
      const next = bumpHousehold(() => ({}));
      const rule: HouseRuleSnapshot = {
        id: req.id,
        encryptedPayload: req.encryptedPayload,
        defaultBonusPoints: req.defaultBonusPoints,
        defaultDeductionPoints: req.defaultDeductionPoints,
        sortOrder: backend.rules.length + 1,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      backend.rules.push(rule);
      return Promise.resolve({ rule, version: next.version });
    },
    updateHouseRule(ruleId, req) {
      const next = bumpHousehold(() => ({}));
      const idx = backend.rules.findIndex((r) => r.id === ruleId);
      const existing = backend.rules[idx];
      if (existing === undefined) {
        throw new Error("House rule not found");
      }
      const updated: HouseRuleSnapshot = {
        ...existing,
        encryptedPayload: req.encryptedPayload,
        defaultBonusPoints: req.defaultBonusPoints,
        defaultDeductionPoints: req.defaultDeductionPoints,
        updatedAt: nowMs,
      };
      backend.rules[idx] = updated;
      return Promise.resolve({ rule: updated, version: next.version });
    },
    deleteHouseRule(ruleId) {
      const next = bumpHousehold(() => ({}));
      backend.rules = backend.rules.filter((r) => r.id !== ruleId);
      return Promise.resolve({ deleted: true, version: next.version });
    },
    listMakeups(includeCleared = false) {
      backend.listMakeupsCalls += 1;
      const makeups = includeCleared
        ? backend.makeups
        : backend.makeups.filter((m) => m.status !== "cleared");
      return Promise.resolve({ makeups: [...makeups] });
    },
    createMakeup(req) {
      const next = bumpHousehold(() => ({}));
      const makeup: MakeupSnapshot = {
        id: req.id,
        ruleId: req.ruleId,
        encryptedPayload: req.encryptedPayload,
        pointsRestored: req.pointsRestored,
        status: "open",
        pendingNoteEnc: null,
        lastFeedbackNoteEnc: null,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      backend.makeups.push(makeup);
      return Promise.resolve({ makeup, version: next.version });
    },
    submitMakeupDone(makeupId, req) {
      const idx = backend.makeups.findIndex((m) => m.id === makeupId);
      const existing = backend.makeups[idx];
      if (existing === undefined) {
        throw new Error("Make-up not found");
      }
      const submitted: MakeupSnapshot = {
        ...existing,
        status: "pending_signoff",
        pendingNoteEnc: req.encryptedNote,
        lastFeedbackNoteEnc: null,
        updatedAt: nowMs + 1000,
      };
      backend.makeups[idx] = submitted;
      const next = bumpHousehold(() => ({}));
      return Promise.resolve({ household: next, makeup: submitted, entry: null });
    },
    signOffMakeup(makeupId, req) {
      const idx = backend.makeups.findIndex((m) => m.id === makeupId);
      const existing = backend.makeups[idx];
      if (existing === undefined || backend.household === null) {
        throw new Error("Make-up not found");
      }
      const nextBalance = backend.household.balance + existing.pointsRestored;
      seqCounter += 1;
      const entry: ActivityEntry = {
        seq: seqCounter,
        id: req.entryId,
        entryType: "makeup_cleared",
        delta: existing.pointsRestored,
        balanceAfter: nextBalance,
        actorSlot: backend.member.slot,
        refId: makeupId,
        encryptedMeta: req.encryptedActivityMeta,
        createdAt: nowMs + 1000,
        reactions: [],
      };
      backend.activity.unshift(entry);
      const cleared: MakeupSnapshot = {
        ...existing,
        status: "cleared",
        pendingNoteEnc: null,
        lastFeedbackNoteEnc: null,
        updatedAt: nowMs + 1000,
      };
      backend.makeups[idx] = cleared;
      const next = bumpHousehold(() => ({ balance: nextBalance }));
      return Promise.resolve({ household: next, makeup: cleared, entry });
    },
    sendBackMakeup(makeupId, req) {
      const idx = backend.makeups.findIndex((m) => m.id === makeupId);
      const existing = backend.makeups[idx];
      if (existing === undefined) {
        throw new Error("Make-up not found");
      }
      const sentBack: MakeupSnapshot = {
        ...existing,
        status: "open",
        pendingNoteEnc: null,
        lastFeedbackNoteEnc: req.encryptedFeedbackNote,
        updatedAt: nowMs + 1000,
      };
      backend.makeups[idx] = sentBack;
      const next = bumpHousehold(() => ({}));
      return Promise.resolve({ household: next, makeup: sentBack, entry: null });
    },
    listShop(includeInactive = false) {
      backend.listShopCalls += 1;
      const rewards = includeInactive ? backend.rewards : backend.rewards.filter((r) => r.active);
      return Promise.resolve({
        rewards: [...rewards],
        redemptions: [...backend.redemptions],
      });
    },
    createReward(req) {
      const next = bumpHousehold(() => ({}));
      const reward: RewardSnapshot = {
        id: req.id,
        encryptedPayload: req.encryptedPayload,
        cost: req.cost,
        stockRemaining: req.stockRemaining,
        cooldownHours: req.cooldownHours,
        lastRedeemedAt: null,
        active: true,
        sortOrder: backend.rewards.length,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      backend.rewards.push(reward);
      return Promise.resolve({ reward, version: next.version });
    },
    updateReward(rewardId, req) {
      const next = bumpHousehold((current) => ({
        pinnedRewardId:
          !req.active && current.pinnedRewardId === rewardId ? null : current.pinnedRewardId,
      }));
      const idx = backend.rewards.findIndex((r) => r.id === rewardId);
      const existing = backend.rewards[idx];
      if (existing === undefined) {
        throw new Error("Reward not found");
      }
      const updated: RewardSnapshot = {
        ...existing,
        encryptedPayload: req.encryptedPayload,
        cost: req.cost,
        stockRemaining: req.stockRemaining,
        cooldownHours: req.cooldownHours,
        active: req.active,
        updatedAt: nowMs,
      };
      backend.rewards[idx] = updated;
      return Promise.resolve({ reward: updated, version: next.version });
    },
    async redeemReward(rewardId, req) {
      if (backend.redeemRewardHook !== null) {
        await backend.redeemRewardHook(rewardId, req.idempotencyKey);
      }
      backend.replayedIdempotencyKeys.push(req.idempotencyKey);
      const idx = backend.rewards.findIndex((r) => r.id === rewardId);
      const existing = backend.rewards[idx];
      if (existing === undefined || backend.household === null) {
        throw new Error("Reward not found");
      }
      if (backend.household.balance < existing.cost) {
        throw new ApiHttpError(
          "Not enough stars to redeem this reward.",
          409,
          "INSUFFICIENT_BALANCE",
        );
      }
      const nextBalance = backend.household.balance - existing.cost;
      seqCounter += 1;
      const entry: ActivityEntry = {
        seq: seqCounter,
        id: req.entryId,
        entryType: "reward_redeemed",
        delta: -existing.cost,
        balanceAfter: nextBalance,
        actorSlot: backend.member.slot,
        refId: req.redemptionId,
        encryptedMeta: req.encryptedActivityMeta,
        createdAt: nowMs + 1000,
        reactions: [],
      };
      backend.activity.unshift(entry);
      const updatedReward: RewardSnapshot = {
        ...existing,
        stockRemaining: existing.stockRemaining === null ? null : existing.stockRemaining - 1,
        lastRedeemedAt: nowMs + 1000,
        updatedAt: nowMs + 1000,
      };
      backend.rewards[idx] = updatedReward;
      const redemption: RedemptionSnapshot = {
        id: req.redemptionId,
        rewardId,
        encryptedSnapshot: req.encryptedSnapshot,
        cost: existing.cost,
        status: "pending",
        redeemedBy: backend.member.slot,
        resolvedNoteEnc: null,
        createdAt: nowMs + 1000,
        resolvedAt: null,
      };
      backend.redemptions.unshift(redemption);
      const next = bumpHousehold((current) => ({
        balance: nextBalance,
        pinnedRewardId: current.pinnedRewardId === rewardId ? null : current.pinnedRewardId,
      }));
      return { household: next, reward: updatedReward, redemption, entry };
    },
    fulfillRedemption(redemptionId, req) {
      const idx = backend.redemptions.findIndex((r) => r.id === redemptionId);
      const existing = backend.redemptions[idx];
      if (existing === undefined) {
        throw new Error("Redemption not found");
      }
      const updated: RedemptionSnapshot = {
        ...existing,
        status: "fulfilled",
        resolvedNoteEnc: req.encryptedResolvedNote,
        resolvedAt: nowMs + 1000,
      };
      backend.redemptions[idx] = updated;
      const next = bumpHousehold(() => ({}));
      return Promise.resolve({ household: next, reward: null, redemption: updated, entry: null });
    },
    refundRedemption(redemptionId, req) {
      const idx = backend.redemptions.findIndex((r) => r.id === redemptionId);
      const existing = backend.redemptions[idx];
      if (existing === undefined || backend.household === null) {
        throw new Error("Redemption not found");
      }
      const nextBalance = backend.household.balance + existing.cost;
      seqCounter += 1;
      const entry: ActivityEntry = {
        seq: seqCounter,
        id: req.entryId,
        entryType: "reward_refunded",
        delta: existing.cost,
        balanceAfter: nextBalance,
        actorSlot: backend.member.slot,
        refId: redemptionId,
        encryptedMeta: req.encryptedActivityMeta,
        createdAt: nowMs + 1000,
        reactions: [],
      };
      backend.activity.unshift(entry);
      const updated: RedemptionSnapshot = {
        ...existing,
        status: "refunded",
        resolvedNoteEnc: req.encryptedResolvedNote,
        resolvedAt: nowMs + 1000,
      };
      backend.redemptions[idx] = updated;
      const next = bumpHousehold(() => ({ balance: nextBalance }));
      return Promise.resolve({ household: next, reward: null, redemption: updated, entry });
    },
    getPushConfig() {
      return Promise.resolve({ vapidPublicKey: null, configured: false });
    },
    listPushSubscriptions() {
      return Promise.resolve([...backend.pushSubscriptions]);
    },
    savePushSubscription(req) {
      const record: PushSubscriptionRecord = {
        id: nextId(),
        memberSlot: backend.member.slot,
        memberId: backend.member.slot,
        endpoint: req.endpoint,
        p256dh: req.p256dh,
        auth: req.auth,
        enabledEvents: [...req.enabledEvents],
        mutedJarIds: [...(req.mutedJarIds ?? [])],
        quietStartMinutes: req.quietStartMinutes,
        quietEndMinutes: req.quietEndMinutes,
        timezone: req.timezone,
        createdAt: nowMs,
        lastSeenAt: nowMs,
      };
      backend.pushSubscriptions = backend.pushSubscriptions.filter(
        (existing) => existing.endpoint !== req.endpoint,
      );
      backend.pushSubscriptions.push(record);
      return Promise.resolve(record);
    },
    createCustomTheme(req) {
      if (backend.household === null) {
        throw new Error("Household not initialized");
      }
      const actor = options.sharedBackend !== undefined ? deviceSlot : backend.member.slot;
      const household = bumpHousehold(() => ({}));
      const theme: CustomThemeSnapshot = {
        id: req.id,
        encryptedPayload: req.encryptedPayload,
        createdBy: actor,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      backend.themes.push(theme);
      return Promise.resolve({ theme, version: household.version });
    },
    updateCustomTheme(themeId, req) {
      if (backend.household === null) {
        throw new Error("Household not initialized");
      }
      const existing = backend.themes.find((t) => t.id === themeId);
      if (existing === undefined) {
        return Promise.reject(
          new ApiHttpError("Custom theme not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const household = bumpHousehold(() => ({}));
      const updated: CustomThemeSnapshot = {
        ...existing,
        encryptedPayload: req.encryptedPayload,
        updatedAt: nowMs,
      };
      backend.themes = backend.themes.map((t) => (t.id === themeId ? updated : t));
      return Promise.resolve({ theme: updated, version: household.version });
    },
    deleteCustomTheme(themeId) {
      if (backend.household === null) {
        throw new Error("Household not initialized");
      }
      const exists = backend.themes.some((t) => t.id === themeId);
      if (!exists) {
        return Promise.reject(
          new ApiHttpError("Custom theme not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const household = bumpHousehold(() => ({}));
      backend.themes = backend.themes.filter((t) => t.id !== themeId);
      return Promise.resolve({ deleted: true, version: household.version });
    },
    deletePushSubscription(endpoint) {
      backend.pushSubscriptions = backend.pushSubscriptions.filter(
        (sub) => sub.endpoint !== endpoint,
      );
      return Promise.resolve();
    },
    notifyPush(req) {
      backend.notifiedEvents.push(req.eventType);
      return Promise.resolve({ sent: 1, pruned: 0, skipped: 0 });
    },
  };

  const keyStore: KeyStorePort = {
    loadKey: (scope) => Promise.resolve(keys.get(scope) ?? null),
    saveKey: (scope, rawKey) => {
      keys.set(scope, rawKey);
      return Promise.resolve();
    },
    clearKey: (scope) => {
      keys.delete(scope);
      return Promise.resolve();
    },
  };

  const liveSync: LiveSyncPort = {
    connect(callbacks) {
      liveCallbacks = callbacks;
      callbacks.onStatusChange(true);
      return () => {
        if (liveCallbacks === callbacks) {
          liveCallbacks = null;
        }
      };
    },
  };

  const offlineCache: OfflineCachePort = {
    saveLastMember(member) {
      lastMember = member;
    },
    loadLastMember() {
      return lastMember;
    },
    saveActiveJarId(jarId) {
      lastActiveJarId = jarId;
    },
    loadActiveJarId() {
      return lastActiveJarId;
    },
    save(scope, _rawKey, snapshot) {
      offlineSnapshots.set(scope, snapshot);
      return Promise.resolve();
    },
    load(scope) {
      return Promise.resolve(offlineSnapshots.get(scope) ?? null);
    },
    clear(scope) {
      offlineSnapshots.delete(scope);
      return Promise.resolve();
    },
  };

  const onlineStatus: OnlineStatusPort = {
    isOnline: () => online,
    subscribe(onChange) {
      onlineListener = onChange;
      return () => {
        onlineListener = null;
      };
    },
  };

  const themeStore: ThemePreferencesPort = {
    load: () => currentTheme,
    save: (pref) => {
      currentTheme = pref;
      activeSelection = { kind: "builtin", preset: pref.preset, mode: pref.mode };
    },
    apply: () => undefined,
    loadSelection: () => activeSelection,
    saveSelection: (selection) => {
      activeSelection = selection;
      savedSelections.push(selection);
      if (selection.kind === "builtin") {
        currentTheme = { preset: selection.preset, mode: selection.mode };
      }
    },
    loadLocalThemes: () => localThemes,
    saveLocalThemes: (themes) => {
      localThemes = [...themes];
    },
    applyDefinition: (definition) => {
      appliedDefinitions.push(definition);
    },
  };

  const privacyLockPort: PrivacyLockPort = {
    load: () => Promise.resolve(lockConfig),
    save: (next) => {
      lockConfig = next;
      return Promise.resolve();
    },
    generateSaltHex: () => "00112233445566778899aabbccddeeff",
    hashPin: (pin, saltHex) => Promise.resolve(`hash:${saltHex}:${pin}`),
  };

  const discreetStore: DiscreetPreferencesPort = {
    load: () => Promise.resolve(discreetConfig),
    save: (next) => {
      discreetConfig = next;
      return Promise.resolve();
    },
  };

  const qrGenerator: QrCodeGeneratorPort = {
    toDataUrl: (payload) => Promise.resolve(`data:image/png;base64,${payload}`),
  };

  const offlineQueue: OfflineQueuePort = {
    load(scope) {
      return Promise.resolve(queuedMutations.get(scope) ?? []);
    },
    save(scope, _rawKey, items) {
      if (items.length === 0) {
        queuedMutations.delete(scope);
      } else {
        queuedMutations.set(scope, [...items]);
      }
      return Promise.resolve();
    },
    clear(scope) {
      queuedMutations.delete(scope);
      return Promise.resolve();
    },
  };

  const cacheMaintenance: CacheMaintenancePort = {
    async clearAppCachesAndReload(scope) {
      clearedCacheScopes.push(scope);
      await offlineCache.clear(scope);
    },
  };

  const platform: PlatformInfoPort = {
    isIosNonStandalone: () => false,
    detectTimezone: () => "America/Los_Angeles",
    getAppVersion: () => "1.0.0",
  };

  const controller: AppController = createAppController({
    api,
    cipher,
    keyStore,
    liveSync,
    offlineCache,
    offlineQueue,
    cacheMaintenance,
    onlineStatus,
    themeStore,
    privacyLockService: createPrivacyLockService(privacyLockPort),
    discreetStore,
    qrGenerator,
    platform,
    createId: nextId,
    now: () => nowMs,
  });

  return {
    controller,
    backend,
    keys,
    offlineSnapshots,
    queuedMutations,
    clearedCacheScopes,
    appliedDefinitions,
    savedSelections,
    getLocalThemes: () => localThemes,
    getActiveSelection: () => activeSelection,
    setOnline(next: boolean) {
      online = next;
      onlineListener?.(next);
    },
    emitLiveVersion(version: number) {
      liveCallbacks?.onEvent({ type: "state_updated", version });
    },
    emitLiveResume() {
      liveCallbacks?.onResume();
    },
  };
}

describe("AppController headless client workflows", () => {
  it("initializes household, generates recovery key & QR without leaking rawKey in state, and pairs member B", async () => {
    const h = createTestHarness();
    await h.controller.start();

    expect(h.controller.getState().session?.kind).toBe("uninitialized");

    const ok = await h.controller.initializeHousehold("member_a", {
      ...DEFAULT_HOUSEHOLD_PROFILE,
      memberAName: "Sam",
      memberBName: "Alex",
      currencyName: "Stars",
    });
    expect(ok).toBe(true);

    const ready = h.controller.getState().session;
    expect(ready?.kind).toBe("ready");
    if (ready?.kind === "ready") {
      expect(ready.profile.memberAName).toBe("Sam");
      expect(ready.profile.currencyName).toBe("Stars");
      expect("rawKey" in ready).toBe(false);
    }

    const recoveryKey = h.controller.getRecoveryKey();
    expect(recoveryKey).not.toBeNull();
    const qrDataUrl = await h.controller.generatePairingQr();
    expect(qrDataUrl).toContain("starjar:v1:");

    // Switch to Member B (unpaired device)
    await h.controller.switchDevMember("member_b");
    expect(h.controller.getState().session?.kind).toBe("needs_pairing");

    // Wrong key fails cleanly
    const badPair = await h.controller.pairWithKeyInput("NOT-A-VALID-KEY");
    expect(badPair).toBe(false);
    expect(h.controller.getState().errorMessage).not.toBeNull();

    // Valid recovery key pairs and decrypts profile
    const goodPair = await h.controller.pairWithKeyInput(recoveryKey ?? "");
    expect(goodPair).toBe(true);
    const bSession = h.controller.getState().session;
    expect(bSession?.kind).toBe("ready");
    if (bSession?.kind === "ready") {
      expect(bSession.profile.memberBName).toBe("Alex");
    }
  });

  it("adjusts points, dispatches push notification, and swaps roles with inline Activity patch (zero redundant listActivity)", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    const adjusted = await h.controller.adjustPoints({
      kind: "bonus",
      amount: 40,
      note: "Made dinner",
    });
    expect(adjusted).toBe(true);
    expect(h.controller.getState().activityItems[0]?.note).toBe("Made dinner");
    expect(h.controller.getState().activityItems[0]?.entry.delta).toBe(40);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.backend.notifiedEvents).toContain("points_adjusted");

    // Reset activity call counter before role swap
    const callsBeforeSwap = h.backend.listActivityCalls;
    const swapped = await h.controller.swapRoles("reset");
    expect(swapped).toBe(true);

    // Inline Activity patch: zero extra listActivity() call needed!
    expect(h.backend.listActivityCalls).toBe(callsBeforeSwap);
    const session = h.controller.getState().session;
    expect(session?.kind).toBe("ready");
    if (session?.kind === "ready") {
      expect(session.household.assignerSlot).toBe("member_b");
      expect(session.household.balance).toBe(0);
    }
    const entryTypes = h.controller.getState().activityItems.map((i) => i.entry.entryType);
    expect(entryTypes.slice(0, 2)).toEqual(["role_swapped", "balance_reset"]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.backend.notifiedEvents).toContain("role_swapped");
  });

  it("runs quests and shop redemptions end-to-end across member switches", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const key = h.controller.getRecoveryKey() ?? "";

    // Assigner creates an approval-gated quest and a reward
    expect(
      await h.controller.saveQuest(null, {
        title: "Morning Walk",
        description: "20 minutes outside",
        points: 30,
        requiresApproval: true,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);
    expect(
      await h.controller.saveReward(null, {
        title: "Movie Night Pick",
        description: "Any movie you want",
        cost: 20,
        stockRemaining: 2,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);

    // Member B pairs, completes quest (pending approval)
    await h.controller.switchDevMember("member_b");
    await h.controller.pairWithKeyInput(key);
    const quest = h.controller.getState().questItems[0];
    expect(quest?.payload.title).toBe("Morning Walk");
    if (quest !== undefined) {
      expect(await h.controller.completeQuest(quest, "Walked 3km!")).toBe(true);
    }
    expect(h.controller.getState().questItems[0]?.quest.status).toBe("pending_approval");
    expect(h.controller.getState().questItems[0]?.pendingNote).toBe("Walked 3km!");

    // Member A approves quest -> balance becomes +30
    await h.controller.switchDevMember("member_a");
    const pending = h.controller.getState().questItems[0];
    if (pending !== undefined) {
      expect(await h.controller.approveQuest(pending)).toBe(true);
    }
    const sessionAfterApprove = h.controller.getState().session;
    expect(sessionAfterApprove?.kind === "ready" ? sessionAfterApprove.household.balance : -1).toBe(
      30,
    );

    // Member B redeems reward -> balance becomes 10
    await h.controller.switchDevMember("member_b");
    const reward = h.controller.getState().rewardItems[0];
    if (reward !== undefined) {
      expect(await h.controller.redeemReward(reward)).toBe(true);
    }
    expect(h.controller.getState().redemptionItems[0]?.redemption.status).toBe("pending");
    expect(h.controller.getState().redemptionItems[0]?.snapshot.title).toBe("Movie Night Pick");

    // Member A fulfills redemption
    await h.controller.switchDevMember("member_a");
    const pendingRedemption = h.controller.getState().redemptionItems[0];
    if (pendingRedemption !== undefined) {
      expect(await h.controller.fulfillRedemption(pendingRedemption, "Popcorn ready!")).toBe(true);
    }
    expect(h.controller.getState().redemptionItems[0]?.redemption.status).toBe("fulfilled");
    expect(h.controller.getState().redemptionItems[0]?.resolvedNote).toBe("Popcorn ready!");
  });

  it("ignores stale live-sync versions and discards stale in-flight refreshes across member switch", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    // Stale/duplicate version does NOT trigger a refresh
    const syncCallsBefore = h.backend.syncWorkspaceCalls;
    h.emitLiveVersion(1);
    await Promise.resolve();
    expect(h.backend.syncWorkspaceCalls).toBe(syncCallsBefore);

    // Start a slow live-sync refresh while on member_a, then switch to member_b before it resolves
    let releaseStaleRefresh: () => void = () => undefined;
    h.backend.syncWorkspaceDelay = () =>
      new Promise<void>((resolve) => {
        releaseStaleRefresh = resolve;
      });
    h.emitLiveVersion(99);
    await Promise.resolve();

    // Switch member while stale refresh is still in flight
    await h.controller.switchDevMember("member_b");
    expect(h.controller.getState().member?.slot).toBe("member_b");
    expect(h.controller.getState().session?.kind).toBe("needs_pairing");

    // Resolve the stale member_a refresh — epoch guard must discard it
    releaseStaleRefresh();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(h.controller.getState().member?.slot).toBe("member_b");
    expect(h.controller.getState().session?.kind).toBe("needs_pairing");
  });

  it("restores encrypted offline workspace snapshot when starting offline", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a", {
      ...DEFAULT_HOUSEHOLD_PROFILE,
      memberAName: "OfflineTest",
    });
    await h.controller.adjustPoints({ kind: "bonus", amount: 15, note: "Cached bonus" });

    // Go offline and start cleanly
    h.setOnline(false);
    await h.controller.start();

    const state = h.controller.getState();
    expect(state.isOffline).toBe(true);
    expect(state.session?.kind).toBe("ready");
    if (state.session?.kind === "ready") {
      expect(state.session.profile.memberAName).toBe("OfflineTest");
      expect(state.session.household.balance).toBe(15);
    }
    expect(state.activityItems[0]?.note).toBe("Cached bonus");
  });

  it("handles profile edits, quest edit/reject/archive, reward edit/refund, and activity pagination", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const key = h.controller.getRecoveryKey() ?? "";

    // Update household labels
    expect(
      await h.controller.updateProfile({
        ...DEFAULT_HOUSEHOLD_PROFILE,
        memberAName: "Jordan",
        memberBName: "Taylor",
        currencyName: "Hearts",
        currencyEmoji: "💛",
      }),
    ).toBe(true);
    expect(h.controller.getState().savedNotice).toContain("saved");

    // Create, edit, reject, and archive a quest
    expect(
      await h.controller.saveQuest(null, {
        title: "Clean Kitchen",
        description: "Counters and sink",
        points: 20,
        requiresApproval: true,
        recurrence: { type: "none" },
      }),
    ).toBe(true);
    const createdQuest = h.controller.getState().questItems[0];
    expect(createdQuest).toBeDefined();
    if (createdQuest !== undefined) {
      expect(
        await h.controller.saveQuest(createdQuest.quest.id, {
          title: "Deep Clean Kitchen",
          description: "Includes stove",
          points: 25,
          requiresApproval: true,
          recurrence: { type: "daily" },
        }),
      ).toBe(true);
      expect(h.controller.getState().questItems[0]?.payload.title).toBe("Deep Clean Kitchen");

      // Member B submits -> Member A rejects with feedback -> Member A archives
      await h.controller.switchDevMember("member_b");
      await h.controller.pairWithKeyInput(key);
      const updatedQuest = h.controller.getState().questItems[0];
      if (updatedQuest !== undefined) {
        expect(await h.controller.completeQuest(updatedQuest, "Done!")).toBe(true);
      }
      await h.controller.switchDevMember("member_a");
      const pendingQuest = h.controller.getState().questItems[0];
      if (pendingQuest !== undefined) {
        expect(await h.controller.rejectQuest(pendingQuest, "Please wipe stove too")).toBe(true);
        expect(h.controller.getState().questItems[0]?.lastRejectionNote).toBe(
          "Please wipe stove too",
        );
        expect(await h.controller.archiveQuest(pendingQuest.quest.id)).toBe(true);
        expect(h.controller.getState().questItems).toHaveLength(0);
      }
    }

    // Create, edit, redeem, and refund a reward
    await h.controller.adjustPoints({ kind: "bonus", amount: 50, note: "Seed balance" });
    expect(
      await h.controller.saveReward(null, {
        title: "Coffee Run",
        description: "Iced latte",
        cost: 15,
        stockRemaining: 5,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);
    const reward = h.controller.getState().rewardItems[0];
    if (reward !== undefined) {
      expect(
        await h.controller.saveReward(reward.reward.id, {
          title: "Fancy Coffee Run",
          description: "Oat milk latte",
          cost: 20,
          stockRemaining: 4,
          cooldownHours: 12,
          active: true,
        }),
      ).toBe(true);
      await h.controller.switchDevMember("member_b");
      const editedReward = h.controller.getState().rewardItems[0];
      if (editedReward !== undefined) {
        expect(await h.controller.redeemReward(editedReward)).toBe(true);
      }
      await h.controller.switchDevMember("member_a");
      const pendingRedemption = h.controller.getState().redemptionItems[0];
      if (pendingRedemption !== undefined) {
        expect(await h.controller.refundRedemption(pendingRedemption, "Shop closed")).toBe(true);
        expect(h.controller.getState().redemptionItems[0]?.redemption.status).toBe("refunded");
        expect(h.controller.getState().redemptionItems[0]?.resolvedNote).toBe("Shop closed");
      }
    }

    // Refresh & loadMoreActivity
    await h.controller.refreshActivity();
    await h.controller.loadMoreActivity();
    expect(h.controller.getState().activityItems.length).toBeGreaterThanOrEqual(2);
  });

  it("manages push subscriptions, discreet mode, theme preferences, and on-device PIN privacy lock", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    // Push config, subscriptions, discreet mode, and test push
    const cfg = await h.controller.getPushConfig();
    expect(cfg.configured).toBe(false);
    await h.controller.savePushSubscription({
      endpoint: "https://push.example.test/sub-1",
      p256dh: "p256dh-placeholder",
      auth: "auth-placeholder",
      enabledEvents: ["points_adjusted", "quest_approved"],
    });
    const prefs = await h.controller.getActivePushPreferences("https://push.example.test/sub-1");
    expect(prefs.enabledEvents).toEqual(["points_adjusted", "quest_approved"]);
    expect(prefs.quietHours).toEqual({
      quietStartMinutes: null,
      quietEndMinutes: null,
      timezone: null,
    });
    const testResult = await h.controller.sendTestPush();
    expect(testResult.sent).toBe(1);
    await h.controller.removePushSubscription("https://push.example.test/sub-1");

    const savedDiscreet = await h.controller.saveDiscreetConfig({
      enabled: true,
      coverTitle: "Calendar",
      coverBody: "Reminder updated",
    });
    expect(savedDiscreet.enabled).toBe(true);
    expect((await h.controller.loadDiscreetConfig()).coverTitle).toBe("Calendar");

    // Theme update
    h.controller.selectBuiltInTheme({ preset: "warm", mode: "light" });
    expect(h.controller.getState().theme).toEqual({ preset: "warm", mode: "light" });

    // Privacy lock: enable PIN, lock, reject wrong PIN, unlock with right PIN, toggle blur, disable
    await h.controller.enablePin("1234", true);
    expect(h.controller.getState().privacyLockConfig.pinEnabled).toBe(true);

    h.controller.lockNow();
    expect(h.controller.getState().isLocked).toBe(true);
    await h.controller.verifyPin("9999");
    expect(h.controller.getState().isLocked).toBe(true);
    expect(h.controller.getState().lockError).toContain("Incorrect");

    await h.controller.verifyPin("1234");
    expect(h.controller.getState().isLocked).toBe(false);

    await h.controller.disablePin();
    expect(h.controller.getState().privacyLockConfig.pinEnabled).toBe(false);

    await h.controller.setBlurOnBackground(true);
    h.controller.lockOnBackground();
    expect(h.controller.getState().isLocked).toBe(true);
    h.controller.dismissBlur();
    expect(h.controller.getState().isLocked).toBe(false);

    h.controller.clearError();
    h.controller.dispose();
  });

  it("supports 1-tap task approval, approval with an encrypted encouraging note, and Quick Notes presets", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    // Save custom Quick Notes presets and verify they survive profile label edits and sync to member_b
    const customPresets = [
      { id: "p-1", kind: "bonus" as const, amount: 10, label: "Unloaded dishwasher" },
      { id: "p-2", kind: "deduction" as const, amount: 5, label: "Left shoes out" },
    ];
    expect(await h.controller.saveQuickNotes(customPresets)).toBe(true);
    const afterPresets = h.controller.getState().session;
    expect(afterPresets?.kind).toBe("ready");
    if (afterPresets?.kind === "ready") {
      expect(afterPresets.profile.quickNotes).toEqual(customPresets);
    }

    expect(
      await h.controller.updateProfile({
        memberAName: "Parent",
        memberBName: "Kid",
        assignerRoleLabel: "Parent",
        earnerRoleLabel: "Kid",
        currencyName: "Stars",
        currencyEmoji: "⭐",
      }),
    ).toBe(true);
    const afterProfileUpdate = h.controller.getState().session;
    expect(afterProfileUpdate?.kind).toBe("ready");
    if (afterProfileUpdate?.kind === "ready") {
      expect(afterProfileUpdate.profile.quickNotes).toEqual(customPresets);
    }

    // Create two approval-gated tasks: one for 1-tap approve, one for approve-with-note
    expect(
      await h.controller.saveQuest(null, {
        title: "Feed the dog",
        description: "",
        points: 10,
        requiresApproval: true,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);
    expect(
      await h.controller.saveQuest(null, {
        title: "Tidy playroom",
        description: "",
        points: 15,
        requiresApproval: true,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);

    // Pair member_b and submit both tasks
    const pairingKey = h.controller.getRecoveryKey() ?? "";
    await h.controller.switchDevMember("member_b");
    expect(await h.controller.pairWithKeyInput(pairingKey)).toBe(true);

    const earnerSession = h.controller.getState().session;
    expect(earnerSession?.kind).toBe("ready");
    if (earnerSession?.kind === "ready") {
      expect(earnerSession.profile.quickNotes).toEqual(customPresets);
    }

    const [firstQuest, secondQuest] = h.controller.getState().questItems;
    expect(firstQuest).toBeDefined();
    expect(secondQuest).toBeDefined();
    if (firstQuest !== undefined && secondQuest !== undefined) {
      expect(await h.controller.completeQuest(firstQuest, "")).toBe(true);
      expect(await h.controller.completeQuest(secondQuest, "All put away!")).toBe(true);
    }

    // Switch back to Organizer: 1-tap approve first, approve-with-note second
    await h.controller.switchDevMember("member_a");
    const pendingList = h.controller.getState().questItems;
    const pendingFirst = pendingList.find((q) => q.payload.title === "Feed the dog");
    const pendingSecond = pendingList.find((q) => q.payload.title === "Tidy playroom");
    expect(pendingFirst).toBeDefined();
    expect(pendingSecond).toBeDefined();

    if (pendingFirst !== undefined) {
      expect(await h.controller.approveQuest(pendingFirst)).toBe(true);
    }
    if (pendingSecond !== undefined) {
      expect(await h.controller.approveQuest(pendingSecond, "Great job cleaning up!")).toBe(true);
    }

    // Verify Earner sees warm approval note on completed task and in History
    await h.controller.switchDevMember("member_b");
    const earnerQuests = h.controller.getState().questItems;
    expect(
      earnerQuests.find((q) => q.payload.title === "Feed the dog")?.lastApprovalNote,
    ).toBeNull();
    expect(earnerQuests.find((q) => q.payload.title === "Tidy playroom")?.lastApprovalNote).toBe(
      "Great job cleaning up!",
    );
    expect(h.controller.getState().activityItems[0]?.note).toBe(
      "Tidy playroom: Great job cleaning up!",
    );

    h.controller.dispose();
  });

  it("manages House Rules, quick Bonus/Slip adjustments, and Make-Up follow-up sign-off end-to-end", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const key = h.controller.getRecoveryKey() ?? "";

    // Organizer creates and edits a House Rule
    expect(
      await h.controller.saveHouseRule(null, {
        title: "Shoes off at door",
        detail: "Put them neatly on the mat",
        defaultBonusPoints: 5,
        defaultDeductionPoints: 10,
      }),
    ).toBe(true);
    const createdRule = h.controller.getState().ruleItems[0];
    expect(createdRule?.payload.title).toBe("Shoes off at door");

    if (createdRule !== undefined) {
      expect(
        await h.controller.saveHouseRule(createdRule.rule.id, {
          title: "Shoes off at the door",
          detail: "Leave them neatly on the entry mat",
          defaultBonusPoints: 5,
          defaultDeductionPoints: 10,
        }),
      ).toBe(true);
    }

    const updatedRule = h.controller.getState().ruleItems[0];
    expect(updatedRule?.payload.title).toBe("Shoes off at the door");

    // Organizer triggers quick Bonus (+5) and Slip (-10) with an attached Make-Up restoring 5 points
    if (updatedRule !== undefined) {
      expect(await h.controller.recordRuleBonus(updatedRule)).toBe(true);
      expect(
        await h.controller.recordRuleSlip(updatedRule, {
          amount: 10,
          note: "Muddy sneakers in hallway",
          createMakeup: true,
          makeupTitle: "Sweep hallway",
          makeupDetail: "Put shoes on mat too",
          makeupPointsRestored: 5,
        }),
      ).toBe(true);
    }
    // Balance is +5 - 10 = -5 and 1 active make-up is pinned
    const afterSlip = h.controller.getState().session;
    expect(afterSlip?.kind).toBe("ready");
    if (afterSlip?.kind === "ready") {
      expect(afterSlip.household.balance).toBe(-5);
    }
    expect(h.controller.getState().makeupItems).toHaveLength(1);

    // Organizer also creates a standalone 0-point Make-Up
    expect(
      await h.controller.createMakeup({
        title: "Put coat on hook",
        detail: "",
        pointsRestored: 0,
      }),
    ).toBe(true);
    expect(h.controller.getState().makeupItems).toHaveLength(2);

    // Pair Earner: sees decrypted rules and both active Make-Ups
    await h.controller.switchDevMember("member_b");
    expect(await h.controller.pairWithKeyInput(key)).toBe(true);
    expect(h.controller.getState().ruleItems[0]?.payload.title).toBe("Shoes off at the door");

    const sweepMakeup = h.controller
      .getState()
      .makeupItems.find((m) => m.payload.title === "Sweep hallway");
    const coatMakeup = h.controller
      .getState()
      .makeupItems.find((m) => m.payload.title === "Put coat on hook");
    expect(sweepMakeup).toBeDefined();
    expect(coatMakeup).toBeDefined();

    // Earner submits both Make-Ups done (one with note, one 1-tap)
    if (sweepMakeup !== undefined && coatMakeup !== undefined) {
      expect(await h.controller.submitMakeupDone(sweepMakeup, "All swept!")).toBe(true);
      expect(await h.controller.submitMakeupDone(coatMakeup)).toBe(true);
    }

    // Organizer sends back sweepMakeup with feedback -> Earner resubmits -> Organizer signs off both
    await h.controller.switchDevMember("member_a");
    const pendingSweep = h.controller
      .getState()
      .makeupItems.find((m) => m.payload.title === "Sweep hallway");
    if (pendingSweep !== undefined) {
      expect(await h.controller.sendBackMakeup(pendingSweep, "Check behind the door")).toBe(true);
    }

    await h.controller.switchDevMember("member_b");
    const reopenedSweep = h.controller
      .getState()
      .makeupItems.find((m) => m.payload.title === "Sweep hallway");
    expect(reopenedSweep?.lastFeedbackNote).toBe("Check behind the door");
    if (reopenedSweep !== undefined) {
      expect(await h.controller.submitMakeupDone(reopenedSweep, "Done behind door too")).toBe(true);
    }

    await h.controller.switchDevMember("member_a");
    for (const item of h.controller.getState().makeupItems) {
      expect(await h.controller.signOffMakeup(item)).toBe(true);
    }

    // All make-ups cleared (hidden!), balance restored from -5 to 0, History logged makeup_cleared
    expect(h.controller.getState().makeupItems).toHaveLength(0);
    const finalSession = h.controller.getState().session;
    if (finalSession?.kind === "ready") {
      expect(finalSession.household.balance).toBe(0);
    }
    expect(h.controller.getState().activityItems[0]?.entry.entryType).toBe("makeup_cleared");

    // Verify client-side JSON export includes decrypted household state
    const exported = h.controller.exportHouseholdJson();
    expect(exported).not.toBeNull();
    expect(exported ?? "").toContain('"app": "Starjar"');
    expect(exported ?? "").toContain("Shoes off at the door");

    // Organizer deletes rule
    if (updatedRule !== undefined) {
      expect(await h.controller.deleteHouseRule(updatedRule.rule.id)).toBe(true);
    }
    expect(h.controller.getState().ruleItems).toHaveLength(0);

    h.controller.dispose();
  });

  it("issues exactly 1 syncWorkspace call and zero individual list calls on boot and WebSocket refresh, filtering inactive rewards for earner", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const recoveryKey = h.controller.getRecoveryKey() ?? "";

    expect(
      await h.controller.saveReward(null, {
        title: "Active Reward",
        description: "Visible to earner",
        cost: 10,
        stockRemaining: null,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);
    expect(
      await h.controller.saveReward(null, {
        title: "Paused Reward",
        description: "Hidden from earner",
        cost: 20,
        stockRemaining: null,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);
    const pausedReward = h.controller
      .getState()
      .rewardItems.find((item) => item.payload.title === "Paused Reward");
    expect(pausedReward).toBeDefined();
    if (pausedReward !== undefined) {
      expect(
        await h.controller.saveReward(pausedReward.reward.id, {
          title: "Paused Reward",
          description: "Hidden from earner",
          cost: 20,
          stockRemaining: null,
          cooldownHours: null,
          active: false,
        }),
      ).toBe(true);
    }

    await h.controller.switchDevMember("member_b");
    expect(await h.controller.pairWithKeyInput(recoveryKey)).toBe(true);

    h.backend.syncWorkspaceCalls = 0;
    h.backend.listQuestsCalls = 0;
    h.backend.listHouseRulesCalls = 0;
    h.backend.listMakeupsCalls = 0;
    h.backend.listShopCalls = 0;
    h.backend.listActivityCalls = 0;

    await h.controller.start();

    expect(h.backend.syncWorkspaceCalls).toBe(1);
    expect(h.backend.listQuestsCalls).toBe(0);
    expect(h.backend.listHouseRulesCalls).toBe(0);
    expect(h.backend.listMakeupsCalls).toBe(0);
    expect(h.backend.listShopCalls).toBe(0);
    expect(h.backend.listActivityCalls).toBe(0);
    expect(h.controller.getState().rewardItems.map((item) => item.payload.title)).toEqual([
      "Active Reward",
    ]);

    if (h.backend.household !== null) {
      h.backend.household = {
        ...h.backend.household,
        version: h.backend.household.version + 1,
      };
      h.emitLiveVersion(h.backend.household.version);
      await new Promise((resolve) => setTimeout(resolve, 15));
    }

    expect(h.backend.syncWorkspaceCalls).toBe(2);
    expect(h.backend.listQuestsCalls).toBe(0);
    expect(h.backend.listHouseRulesCalls).toBe(0);
    expect(h.backend.listMakeupsCalls).toBe(0);
    expect(h.backend.listShopCalls).toBe(0);
    expect(h.backend.listActivityCalls).toBe(0);

    h.backend.member = { slot: "member_a", devMode: true };
    h.backend.syncWorkspaceCalls = 0;
    await h.controller.start();

    expect(h.backend.syncWorkspaceCalls).toBe(1);
    expect(h.backend.listQuestsCalls).toBe(0);
    expect(h.backend.listHouseRulesCalls).toBe(0);
    expect(h.backend.listMakeupsCalls).toBe(0);
    expect(h.backend.listShopCalls).toBe(0);
    expect(h.backend.listActivityCalls).toBe(0);
    expect(h.controller.getState().rewardItems.map((item) => item.payload.title)).toEqual([
      "Active Reward",
      "Paused Reward",
    ]);

    h.controller.dispose();
  });

  it("applies online optimistic updates immediately before server resolves and rolls back cleanly on 4xx rejection", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    expect(h.controller.getState().appVersion).toBe("1.0.0");

    const deferred: { reject: ((err: Error) => void) | null } = { reject: null };
    h.backend.adjustPointsHook = () =>
      new Promise<void>((_resolve, reject) => {
        deferred.reject = reject;
      });

    const pendingAdjust = h.controller.adjustPoints({
      kind: "bonus",
      amount: 25,
      note: "Optimistic bonus",
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    const midSession = h.controller.getState().session;
    expect(midSession?.kind).toBe("ready");
    if (midSession?.kind === "ready") {
      expect(midSession.household.balance).toBe(25);
    }
    expect(h.controller.getState().activityItems[0]?.note).toBe("Optimistic bonus");
    expect(h.controller.getState().pendingQueueCount).toBe(0);

    expect(deferred.reject).not.toBeNull();
    deferred.reject?.(
      new ApiHttpError("Only the Organizer can award points.", 403, "UNAUTHORIZED_ROLE"),
    );
    expect(await pendingAdjust).toBe(false);

    const rolledBack = h.controller.getState().session;
    expect(rolledBack?.kind).toBe("ready");
    if (rolledBack?.kind === "ready") {
      expect(rolledBack.household.balance).toBe(0);
    }
    expect(h.controller.getState().activityItems).toHaveLength(0);
    expect(h.controller.getState().errorMessage).toBe("Only the Organizer can award points.");
    expect(h.controller.getState().pendingQueueCount).toBe(0);
    expect(h.controller.getState().syncConflicts).toHaveLength(0);

    h.controller.dispose();
  });

  it("enqueues offline mutations with Idempotency-Key, updates local state immediately, and replays FIFO on reconnect without duplicates", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const recoveryKey = h.controller.getRecoveryKey() ?? "";

    expect(
      await h.controller.saveQuest(null, {
        title: "Make Bed",
        description: "Tidy sheets",
        points: 10,
        requiresApproval: false,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);
    expect(
      await h.controller.saveQuest(null, {
        title: "Clean Desk",
        description: "Wipe surface",
        points: 15,
        requiresApproval: true,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);
    expect(
      await h.controller.saveHouseRule(null, {
        title: "Shoes on mat",
        detail: "",
        defaultBonusPoints: 8,
        defaultDeductionPoints: 3,
      }),
    ).toBe(true);
    expect(
      await h.controller.saveReward(null, {
        title: "Ice Cream",
        description: "One scoop",
        cost: 12,
        stockRemaining: 2,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);

    await h.controller.switchDevMember("member_b");
    expect(await h.controller.pairWithKeyInput(recoveryKey)).toBe(true);
    const approvalQuest = h.controller
      .getState()
      .questItems.find((q) => q.payload.title === "Clean Desk");
    expect(approvalQuest).toBeDefined();
    if (approvalQuest !== undefined) {
      expect(await h.controller.completeQuest(approvalQuest, "All clean")).toBe(true);
    }

    await h.controller.switchDevMember("member_a");
    h.backend.replayedIdempotencyKeys = [];
    h.setOnline(false);

    const rule = h.controller.getState().ruleItems[0];
    const pendingApprove = h.controller
      .getState()
      .questItems.find((q) => q.payload.title === "Clean Desk");
    expect(rule).toBeDefined();
    expect(pendingApprove).toBeDefined();

    expect(
      await h.controller.adjustPoints({ kind: "bonus", amount: 20, note: "Offline bonus" }),
    ).toBe(true);
    if (rule !== undefined) {
      expect(await h.controller.recordRuleBonus(rule)).toBe(true);
      expect(
        await h.controller.recordRuleSlip(rule, {
          amount: 3,
          note: "Forgot mat",
          createMakeup: false,
          makeupTitle: "",
          makeupDetail: "",
          makeupPointsRestored: 0,
        }),
      ).toBe(true);
      expect(
        await h.controller.recordRuleSlip(rule, {
          amount: 5,
          note: "Needs makeup",
          createMakeup: true,
          makeupTitle: "Sweep",
          makeupDetail: "",
          makeupPointsRestored: 5,
        }),
      ).toBe(false);
    }
    if (pendingApprove !== undefined) {
      expect(await h.controller.approveQuest(pendingApprove, "Looks spotless!")).toBe(true);
    }

    const offlineState = h.controller.getState();
    expect(offlineState.isOffline).toBe(true);
    expect(offlineState.pendingQueueCount).toBe(4);
    expect(offlineState.session?.kind).toBe("ready");
    if (offlineState.session?.kind === "ready") {
      expect(offlineState.session.household.balance).toBe(40);
    }
    expect(
      offlineState.questItems.find((q) => q.payload.title === "Clean Desk")?.quest.status,
    ).toBe("completed");
    expect(
      offlineState.questItems.find((q) => q.payload.title === "Clean Desk")?.lastApprovalNote,
    ).toBe("Looks spotless!");

    const storedQueue = h.queuedMutations.get("dev:member_a:jar:jar-primary") ?? [];
    expect(storedQueue).toHaveLength(4);
    const expectedKeys = storedQueue.map((item) => item.payload.idempotencyKey);
    expect(expectedKeys.every((key) => key.length > 0)).toBe(true);

    h.setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(h.backend.replayedIdempotencyKeys).toEqual(expectedKeys);
    expect(h.controller.getState().isOffline).toBe(false);
    expect(h.controller.getState().pendingQueueCount).toBe(0);
    expect(h.controller.getState().syncConflicts).toHaveLength(0);
    const syncedSession = h.controller.getState().session;
    expect(syncedSession?.kind).toBe("ready");
    if (syncedSession?.kind === "ready") {
      expect(syncedSession.household.balance).toBe(40);
    }
    expect(h.backend.activity).toHaveLength(4);

    await h.controller.switchDevMember("member_b");
    h.backend.replayedIdempotencyKeys = [];
    h.setOnline(false);

    const directQuest = h.controller
      .getState()
      .questItems.find((q) => q.payload.title === "Make Bed");
    const reward = h.controller.getState().rewardItems[0];
    expect(directQuest).toBeDefined();
    expect(reward).toBeDefined();
    if (directQuest !== undefined && reward !== undefined) {
      expect(await h.controller.completeQuest(directQuest, "")).toBe(true);
      expect(await h.controller.redeemReward(reward)).toBe(true);
    }

    const earnerOffline = h.controller.getState();
    expect(earnerOffline.pendingQueueCount).toBe(2);
    if (earnerOffline.session?.kind === "ready") {
      expect(earnerOffline.session.household.balance).toBe(38);
    }
    expect(earnerOffline.rewardItems[0]?.reward.stockRemaining).toBe(1);
    expect(earnerOffline.redemptionItems[0]?.redemption.status).toBe("pending");

    const earnerKeys = (h.queuedMutations.get("dev:member_b:jar:jar-primary") ?? []).map(
      (item) => item.payload.idempotencyKey,
    );

    h.setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(h.backend.replayedIdempotencyKeys).toEqual(earnerKeys);
    expect(h.controller.getState().pendingQueueCount).toBe(0);
    const earnerReconciled = h.controller.getState().session;
    if (earnerReconciled?.kind === "ready") {
      expect(earnerReconciled.household.balance).toBe(38);
    }
    expect(h.backend.redemptions).toHaveLength(1);

    h.controller.dispose();
  });

  it("enqueues mutation on transient online network failure and surfaces 4xx replay conflicts with retry and dismiss", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const recoveryKey = h.controller.getRecoveryKey() ?? "";

    expect(
      await h.controller.saveReward(null, {
        title: "Late Bedtime",
        description: "30 extra minutes",
        cost: 20,
        stockRemaining: 1,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);
    expect(await h.controller.adjustPoints({ kind: "bonus", amount: 25, note: "Seed" })).toBe(true);

    await h.controller.switchDevMember("member_b");
    expect(await h.controller.pairWithKeyInput(recoveryKey)).toBe(true);

    h.backend.redeemRewardHook = () => Promise.reject(new TypeError("Failed to fetch"));
    const reward = h.controller.getState().rewardItems[0];
    expect(reward).toBeDefined();
    if (reward !== undefined) {
      expect(await h.controller.redeemReward(reward)).toBe(true);
    }
    expect(h.controller.getState().isOffline).toBe(true);
    expect(h.controller.getState().pendingQueueCount).toBe(1);
    const afterDrop = h.controller.getState().session;
    if (afterDrop?.kind === "ready") {
      expect(afterDrop.household.balance).toBe(5);
    }

    h.backend.redeemRewardHook = null;
    if (h.backend.household !== null) {
      h.backend.household = {
        ...h.backend.household,
        balance: 5,
        version: h.backend.household.version + 1,
      };
    }

    h.setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 30));

    const conflictState = h.controller.getState();
    expect(conflictState.pendingQueueCount).toBe(0);
    expect(conflictState.syncConflicts).toHaveLength(1);
    expect(conflictState.syncConflicts[0]?.summary).toContain("Late Bedtime");
    expect(conflictState.syncConflicts[0]?.errorMessage).toContain("Not enough stars");

    const conflictId = conflictState.syncConflicts[0]?.id ?? "";

    await h.controller.retrySyncConflict(conflictId);
    expect(h.controller.getState().syncConflicts).toHaveLength(1);

    if (h.backend.household !== null) {
      h.backend.household = {
        ...h.backend.household,
        balance: 25,
        version: h.backend.household.version + 1,
      };
    }
    await h.controller.retrySyncConflict(conflictId);
    expect(h.controller.getState().syncConflicts).toHaveLength(0);
    expect(h.controller.getState().pendingQueueCount).toBe(0);
    const postRetrySession = h.controller.getState().session;
    if (postRetrySession?.kind === "ready") {
      expect(postRetrySession.household.balance).toBe(5);
    }

    h.setOnline(false);
    h.backend.redeemRewardHook = () =>
      Promise.reject(new ApiHttpError("Reward is out of stock.", 409, "OUT_OF_STOCK"));
    const updatedReward = h.controller.getState().rewardItems[0];
    if (updatedReward !== undefined) {
      expect(await h.controller.redeemReward(updatedReward)).toBe(true);
    }
    h.setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(h.controller.getState().syncConflicts).toHaveLength(1);

    const dismissId = h.controller.getState().syncConflicts[0]?.id ?? "";
    await h.controller.dismissSyncConflict(dismissId);
    expect(h.controller.getState().syncConflicts).toHaveLength(0);
    expect(h.queuedMutations.get("dev:member_b:jar:jar-primary")).toBeUndefined();

    h.controller.dispose();
  });

  it("clears cached offline snapshots via clearCacheAndReload without touching pairing keys or queued mutations", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    await h.controller.adjustPoints({ kind: "bonus", amount: 10, note: "Cached" });

    h.setOnline(false);
    await h.controller.adjustPoints({ kind: "bonus", amount: 5, note: "Queued offline" });

    expect(h.keys.has("dev:member_a:jar:jar-primary")).toBe(true);
    expect(h.offlineSnapshots.has("dev:member_a:jar:jar-primary")).toBe(true);
    expect(h.queuedMutations.get("dev:member_a:jar:jar-primary")).toHaveLength(1);

    await h.controller.clearCacheAndReload();

    expect(h.clearedCacheScopes).toEqual(["dev:member_a:jar:jar-primary"]);
    expect(h.offlineSnapshots.has("dev:member_a:jar:jar-primary")).toBe(false);
    expect(h.keys.has("dev:member_a:jar:jar-primary")).toBe(true);
    expect(h.queuedMutations.get("dev:member_a:jar:jar-primary")).toHaveLength(1);

    h.controller.dispose();
  });

  it("toggles Pause Mode, updates offline cache and export metadata, refreshes quests on resume, and rejects non-assigner", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const recoveryKey = h.controller.getRecoveryKey() ?? "";

    expect(
      await h.controller.saveQuest(null, {
        title: "Daily Reading",
        description: "20 minutes",
        points: 10,
        requiresApproval: false,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);

    await h.controller.switchDevMember("member_b");
    expect(await h.controller.pairWithKeyInput(recoveryKey)).toBe(true);
    const dailyQuest = h.controller.getState().questItems[0];
    expect(dailyQuest).toBeDefined();
    if (dailyQuest !== undefined) {
      expect(await h.controller.completeQuest(dailyQuest, "")).toBe(true);
    }
    expect(h.controller.getState().questItems[0]?.quest.status).toBe("completed");

    expect(await h.controller.setPauseMode(true)).toBe(false);
    expect(h.controller.getState().errorMessage).toContain("Assigner");

    await h.controller.switchDevMember("member_a");
    const listQuestsBeforePause = h.backend.listQuestsCalls;
    expect(await h.controller.setPauseMode(true)).toBe(true);

    const pausedState = h.controller.getState();
    expect(pausedState.savedNotice).toBe("Pause mode is on. Recurring streaks are protected.");
    expect(pausedState.session?.kind).toBe("ready");
    if (pausedState.session?.kind === "ready") {
      expect(pausedState.session.household.pausedAt).not.toBeNull();
    }
    expect(h.backend.listQuestsCalls).toBe(listQuestsBeforePause);
    expect(
      h.offlineSnapshots.get("dev:member_a:jar:jar-primary")?.household.pausedAt,
    ).not.toBeNull();
    expect(h.controller.exportHouseholdJson() ?? "").toContain('"pausedAt":');

    expect(await h.controller.setPauseMode(false)).toBe(true);

    const resumedState = h.controller.getState();
    expect(resumedState.savedNotice).toBe("Pause mode is off.");
    if (resumedState.session?.kind === "ready") {
      expect(resumedState.session.household.pausedAt).toBeNull();
    }
    expect(h.backend.listQuestsCalls).toBe(listQuestsBeforePause + 1);
    expect(resumedState.questItems[0]?.quest.status).toBe("open");
    expect(h.offlineSnapshots.get("dev:member_a:jar:jar-primary")?.household.pausedAt).toBeNull();

    h.controller.dispose();
  });

  it("saves and reads per-device push quiet hours and exposes detected timezone", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    expect(h.controller.detectTimezone()).toBe("America/Los_Angeles");

    const defaultPrefs = await h.controller.getActivePushPreferences(null);
    expect(defaultPrefs.quietHours).toEqual({
      quietStartMinutes: null,
      quietEndMinutes: null,
      timezone: null,
    });

    await h.controller.savePushSubscription({
      endpoint: "https://push.example.test/device-quiet",
      p256dh: "p256dh-val",
      auth: "auth-val",
      enabledEvents: ["quest_submitted", "reward_redeemed"],
      quietHours: {
        quietStartMinutes: 22 * 60,
        quietEndMinutes: 7 * 60,
        timezone: "America/Los_Angeles",
      },
    });

    const loaded = await h.controller.getActivePushPreferences(
      "https://push.example.test/device-quiet",
    );
    expect(loaded.enabledEvents).toEqual(["quest_submitted", "reward_redeemed"]);
    expect(loaded.quietHours).toEqual({
      quietStartMinutes: 1320,
      quietEndMinutes: 420,
      timezone: "America/Los_Angeles",
    });

    await h.controller.savePushSubscription({
      endpoint: "https://push.example.test/device-quiet",
      p256dh: "p256dh-val",
      auth: "auth-val",
      enabledEvents: ["quest_submitted"],
      quietHours: {
        quietStartMinutes: null,
        quietEndMinutes: null,
        timezone: null,
      },
    });

    const cleared = await h.controller.getActivePushPreferences(
      "https://push.example.test/device-quiet",
    );
    expect(cleared.enabledEvents).toEqual(["quest_submitted"]);
    expect(cleared.quietHours).toEqual({
      quietStartMinutes: null,
      quietEndMinutes: null,
      timezone: null,
    });

    const unknown = await h.controller.getActivePushPreferences("https://push.example.test/other");
    expect(unknown.quietHours).toEqual({
      quietStartMinutes: null,
      quietEndMinutes: null,
      timezone: null,
    });

    h.controller.dispose();
  });

  it("allows earner to pin an active reward goal, rolls back invalid pins, and clears pin on redemption", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const recoveryKey = h.controller.getRecoveryKey() ?? "";

    expect(
      await h.controller.saveReward(null, {
        title: "Pick Movie Night",
        description: "Popcorn included",
        cost: 50,
        stockRemaining: null,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);
    expect(await h.controller.adjustPoints({ kind: "bonus", amount: 50, note: "Great week" })).toBe(
      true,
    );

    await h.controller.switchDevMember("member_b");
    expect(await h.controller.pairWithKeyInput(recoveryKey)).toBe(true);

    const movieReward = h.controller.getState().rewardItems[0];
    expect(movieReward).toBeDefined();
    if (movieReward === undefined) {
      return;
    }

    expect(await h.controller.pinGoalReward(movieReward.reward.id)).toBe(true);
    const pinnedSession = h.controller.getState().session;
    expect(pinnedSession?.kind).toBe("ready");
    if (pinnedSession?.kind === "ready") {
      expect(pinnedSession.household.pinnedRewardId).toBe(movieReward.reward.id);
    }

    expect(await h.controller.pinGoalReward("missing-reward-id")).toBe(false);
    const afterInvalidPin = h.controller.getState().session;
    if (afterInvalidPin?.kind === "ready") {
      expect(afterInvalidPin.household.pinnedRewardId).toBe(movieReward.reward.id);
    }

    expect(await h.controller.redeemReward(movieReward)).toBe(true);
    const afterRedeem = h.controller.getState().session;
    if (afterRedeem?.kind === "ready") {
      expect(afterRedeem.household.pinnedRewardId).toBeNull();
      expect(afterRedeem.household.balance).toBe(0);
    }

    h.controller.dispose();
  });

  it("tracks undoable bonus/deduct adjustments, restores balance via idempotent undo without double-undo, and supports History reverse", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    expect(
      await h.controller.adjustPoints({ kind: "bonus", amount: 50, note: "Helped with dinner" }),
    ).toBe(true);

    const afterBonus = h.controller.getState();
    expect(afterBonus.undoableAdjustment).not.toBeNull();
    expect(afterBonus.undoableAdjustment?.kind).toBe("bonus");
    expect(afterBonus.undoableAdjustment?.amount).toBe(50);
    if (afterBonus.session?.kind === "ready") {
      expect(afterBonus.session.household.balance).toBe(50);
    }

    const [firstUndo, secondUndo] = await Promise.all([
      h.controller.undoLastAdjustment(),
      h.controller.undoLastAdjustment(),
    ]);
    expect(firstUndo).toBe(true);
    expect(secondUndo).toBe(false);
    expect(await h.controller.undoLastAdjustment()).toBe(false);

    const afterUndo = h.controller.getState();
    expect(afterUndo.undoableAdjustment).toBeNull();
    if (afterUndo.session?.kind === "ready") {
      expect(afterUndo.session.household.balance).toBe(0);
    }
    expect(afterUndo.activityItems).toHaveLength(2);
    expect(afterUndo.activityItems[0]?.entry.entryType).toBe("points_deducted");
    expect(afterUndo.activityItems[0]?.entry.delta).toBe(-50);
    expect(afterUndo.activityItems[0]?.entry.refId).toBe(afterUndo.activityItems[1]?.entry.id);
    expect(afterUndo.activityItems[0]?.note).toBe("Undo: Helped with dinner");

    expect(await h.controller.adjustPoints({ kind: "deduction", amount: 15, note: "" })).toBe(true);
    expect(h.controller.getState().undoableAdjustment?.kind).toBe("deduction");
    h.controller.dismissUndoToast();
    expect(h.controller.getState().undoableAdjustment).toBeNull();

    const deductionItem = h.controller.getState().activityItems[0];
    expect(deductionItem).toBeDefined();
    if (deductionItem !== undefined) {
      expect(await h.controller.reverseAdjustment(deductionItem)).toBe(true);
      expect(h.controller.getState().activityItems[0]?.note).toBe("Undo deduction");
      const afterReverseSession = h.controller.getState().session;
      if (afterReverseSession?.kind === "ready") {
        expect(afterReverseSession.household.balance).toBe(0);
      }
      expect(await h.controller.reverseAdjustment(deductionItem)).toBe(false);
    }

    h.controller.dispose();
  });

  it("toggles 1-tap emoji reactions on quest_approved activity entries and updates weeklyRecap locally", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const recoveryKey = h.controller.getRecoveryKey() ?? "";

    expect(h.controller.getState().weeklyRecap.hasActivity).toBe(false);

    expect(
      await h.controller.saveQuest(null, {
        title: "Tidy playroom",
        description: "",
        points: 20,
        requiresApproval: true,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);
    expect(
      await h.controller.saveReward(null, {
        title: "Extra Story",
        description: "",
        cost: 10,
        stockRemaining: null,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);

    await h.controller.switchDevMember("member_b");
    expect(await h.controller.pairWithKeyInput(recoveryKey)).toBe(true);
    const quest = h.controller.getState().questItems[0];
    expect(quest).toBeDefined();
    if (quest !== undefined) {
      expect(await h.controller.completeQuest(quest, "All clean!")).toBe(true);
    }

    await h.controller.switchDevMember("member_a");
    const pending = h.controller.getState().questItems[0];
    expect(pending).toBeDefined();
    if (pending !== undefined) {
      expect(await h.controller.approveQuest(pending, "So proud of you!")).toBe(true);
    }

    await h.controller.switchDevMember("member_b");
    const reward = h.controller.getState().rewardItems[0];
    if (reward !== undefined) {
      expect(await h.controller.redeemReward(reward)).toBe(true);
    }

    const syncCallsBeforeReact = h.backend.syncWorkspaceCalls;
    const approvalEntry = h.controller
      .getState()
      .activityItems.find((item) => item.entry.entryType === "quest_approved");
    expect(approvalEntry).toBeDefined();
    if (approvalEntry === undefined) {
      return;
    }

    expect(await h.controller.reactToActivity(approvalEntry.entry.id, "❤️")).toBe(true);
    const reactedEntry = h.controller
      .getState()
      .activityItems.find((item) => item.entry.id === approvalEntry.entry.id);
    expect(reactedEntry?.entry.reactions).toHaveLength(1);
    expect(reactedEntry?.entry.reactions[0]?.memberSlot).toBe("member_b");
    expect(reactedEntry?.entry.reactions[0]?.reaction).toBe("❤️");

    expect(await h.controller.reactToActivity(approvalEntry.entry.id, "❤️")).toBe(true);
    const clearedEntry = h.controller
      .getState()
      .activityItems.find((item) => item.entry.id === approvalEntry.entry.id);
    expect(clearedEntry?.entry.reactions).toEqual([]);

    expect(h.backend.syncWorkspaceCalls).toBe(syncCallsBeforeReact);

    const recap = h.controller.getState().weeklyRecap;
    expect(recap.hasActivity).toBe(true);
    expect(recap.starsEarned).toBe(20);
    expect(recap.tasksCompleted).toBe(1);
    expect(recap.activeStreaks).toBe(1);
    expect(recap.longestStreak).toBe(1);
    expect(recap.rewardsEnjoyed).toBe(1);

    h.controller.dispose();
  });

  it("lets both Organizer and Earner create, edit, move scope, and delete local and encrypted household custom themes", async () => {
    const h = createTestHarness();
    await h.controller.start();
    expect(await h.controller.initializeHousehold("member_a")).toBe(true);
    const recoveryKey = h.controller.getRecoveryKey();
    expect(recoveryKey).not.toBeNull();
    if (recoveryKey === null) {
      return;
    }

    const cabinDef: ThemeDefinition = {
      mode: "light",
      fontStyle: "serif",
      cardStyle: "porcelain",
      backdropPattern: "fawn_spots",
      headerEmblem: "antler_star",
      tokens: deriveGuidedThemePalette({
        mode: "light",
        accentHex: "#9c5a3c",
        surfaceMood: "parchment",
      }),
    };

    expect(
      await h.controller.saveCustomTheme({
        id: null,
        scope: "local",
        payload: { name: "Cozy Cabin", definition: cabinDef },
      }),
    ).toBe(true);

    const localTheme = h.controller.getState().localCustomThemes[0];
    expect(localTheme).toBeDefined();
    if (localTheme === undefined) {
      return;
    }
    expect(localTheme.scope).toBe("local");
    expect(localTheme.payload.name).toBe("Cozy Cabin");
    expect(h.controller.getState().activeThemeSelection).toEqual({
      kind: "custom",
      scope: "local",
      themeId: localTheme.id,
    });
    expect(h.controller.getState().resolvedTheme).toEqual(cabinDef);
    expect(h.backend.themes).toHaveLength(0);

    const editedCabinDef: ThemeDefinition = {
      ...cabinDef,
      headerEmblem: "leaf",
    };
    expect(
      await h.controller.saveCustomTheme({
        id: localTheme.id,
        scope: "household",
        previousScope: "local",
        payload: { name: "Forest Cabin", definition: editedCabinDef },
      }),
    ).toBe(true);

    expect(h.controller.getState().localCustomThemes).toHaveLength(0);
    expect(h.controller.getState().sharedCustomThemes).toHaveLength(1);
    const sharedTheme = h.controller.getState().sharedCustomThemes[0];
    expect(sharedTheme).toBeDefined();
    if (sharedTheme === undefined) {
      return;
    }
    expect(sharedTheme.payload.name).toBe("Forest Cabin");
    expect(sharedTheme.createdBy).toBe("member_a");
    expect(h.controller.getState().activeThemeSelection).toEqual({
      kind: "custom",
      scope: "household",
      themeId: sharedTheme.id,
    });
    expect(JSON.stringify(h.backend.themes)).not.toContain("Forest Cabin");
    expect(JSON.stringify(h.backend.themes)).not.toContain("#9c5a3c");

    await h.controller.switchDevMember("member_b");
    expect(await h.controller.pairWithKeyInput(recoveryKey)).toBe(true);
    expect(h.controller.getState().sharedCustomThemes).toHaveLength(1);
    expect(h.controller.getState().sharedCustomThemes[0]?.payload.name).toBe("Forest Cabin");

    const starlightDef: ThemeDefinition = {
      mode: "dark",
      fontStyle: "rounded",
      cardStyle: "soft",
      backdropPattern: "starlight",
      headerEmblem: "star",
      tokens: deriveGuidedThemePalette({
        mode: "dark",
        accentHex: "#7c9ef2",
        surfaceMood: "midnight",
      }),
    };

    expect(
      await h.controller.saveCustomTheme({
        id: null,
        scope: "household",
        payload: { name: "Earner Starlight", definition: starlightDef },
      }),
    ).toBe(true);
    expect(h.controller.getState().sharedCustomThemes).toHaveLength(2);
    const earnerTheme = h.controller
      .getState()
      .sharedCustomThemes.find((t) => t.payload.name === "Earner Starlight");
    expect(earnerTheme?.createdBy).toBe("member_b");

    if (earnerTheme !== undefined) {
      expect(
        await h.controller.saveCustomTheme({
          id: earnerTheme.id,
          scope: "household",
          previousScope: "household",
          payload: { name: "Earner Starlight V2", definition: starlightDef },
        }),
      ).toBe(true);
      expect(
        h.controller.getState().sharedCustomThemes.find((t) => t.id === earnerTheme.id)?.payload
          .name,
      ).toBe("Earner Starlight V2");

      expect(
        await h.controller.saveCustomTheme({
          id: earnerTheme.id,
          scope: "local",
          previousScope: "household",
          payload: { name: "Earner Private", definition: starlightDef },
        }),
      ).toBe(true);
      expect(h.controller.getState().sharedCustomThemes).toHaveLength(1);
      expect(h.controller.getState().localCustomThemes).toHaveLength(1);
      expect(h.controller.getState().localCustomThemes[0]?.payload.name).toBe("Earner Private");

      expect(await h.controller.deleteCustomTheme("local", earnerTheme.id)).toBe(true);
      expect(h.controller.getState().localCustomThemes).toHaveLength(0);
      expect(h.controller.getState().activeThemeSelection).toEqual({
        kind: "builtin",
        preset: "minimal",
        mode: "dark",
      });
    }

    h.controller.dispose();
  });

  it("keeps active theme per device and falls back gracefully when another member deletes the active shared theme", async () => {
    const deviceA = createTestHarness({ initialSlot: "member_a" });
    await deviceA.controller.start();
    expect(await deviceA.controller.initializeHousehold("member_a")).toBe(true);
    const recoveryKey = deviceA.controller.getRecoveryKey();
    expect(recoveryKey).not.toBeNull();
    if (recoveryKey === null) {
      return;
    }

    const deviceB = createTestHarness({
      sharedBackend: deviceA.backend,
      initialSlot: "member_b",
    });
    await deviceB.controller.start();
    expect(await deviceB.controller.pairWithKeyInput(recoveryKey)).toBe(true);

    const sharedDef: ThemeDefinition = {
      mode: "light",
      fontStyle: "serif",
      cardStyle: "porcelain",
      backdropPattern: "fawn_spots",
      headerEmblem: "antler_star",
      tokens: deriveGuidedThemePalette({
        mode: "light",
        accentHex: "#9c5a3c",
        surfaceMood: "parchment",
      }),
    };

    expect(
      await deviceA.controller.saveCustomTheme({
        id: null,
        scope: "household",
        payload: { name: "Shared Storybook", definition: sharedDef },
      }),
    ).toBe(true);
    const sharedThemeId = deviceA.controller.getState().sharedCustomThemes[0]?.id;
    expect(sharedThemeId).toBeDefined();
    if (sharedThemeId === undefined) {
      return;
    }

    deviceA.controller.selectBuiltInTheme({ preset: "warm", mode: "dark" });
    expect(deviceA.controller.getState().activeThemeSelection).toEqual({
      kind: "builtin",
      preset: "warm",
      mode: "dark",
    });

    deviceB.emitLiveVersion(deviceA.backend.household?.version ?? 99);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(deviceB.controller.getState().sharedCustomThemes).toHaveLength(1);

    deviceB.controller.selectCustomTheme("household", sharedThemeId);
    expect(deviceB.controller.getState().activeThemeSelection).toEqual({
      kind: "custom",
      scope: "household",
      themeId: sharedThemeId,
    });
    expect(deviceB.controller.getState().resolvedTheme).toEqual(sharedDef);
    expect(deviceA.controller.getState().activeThemeSelection).toEqual({
      kind: "builtin",
      preset: "warm",
      mode: "dark",
    });

    const appliedCountBeforeDelete = deviceB.appliedDefinitions.length;
    expect(await deviceA.controller.deleteCustomTheme("household", sharedThemeId)).toBe(true);

    deviceB.emitLiveVersion(deviceA.backend.household?.version ?? 100);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(deviceB.controller.getState().sharedCustomThemes).toHaveLength(0);
    expect(deviceB.controller.getState().activeThemeSelection).toEqual({
      kind: "builtin",
      preset: "minimal",
      mode: "light",
    });
    expect(deviceB.controller.getState().resolvedTheme).toEqual(
      resolveBuiltInThemeDefinition({ preset: "minimal", mode: "light" }),
    );
    expect(deviceB.getActiveSelection()).toEqual({
      kind: "builtin",
      preset: "minimal",
      mode: "light",
    });
    expect(deviceB.appliedDefinitions.length).toBeGreaterThan(appliedCountBeforeDelete);
    expect(deviceB.appliedDefinitions[deviceB.appliedDefinitions.length - 1]).toEqual(
      resolveBuiltInThemeDefinition({ preset: "minimal", mode: "light" }),
    );

    deviceA.controller.dispose();
    deviceB.controller.dispose();
  });

  it("persists local and shared custom themes in offline cache and includes them in JSON export", async () => {
    const h = createTestHarness();
    await h.controller.start();
    expect(await h.controller.initializeHousehold("member_a")).toBe(true);

    const localDef = resolveBuiltInThemeDefinition({ preset: "lottie", mode: "light" });
    const sharedDef = resolveBuiltInThemeDefinition({ preset: "warm", mode: "dark" });

    expect(
      await h.controller.saveCustomTheme({
        id: null,
        scope: "local",
        payload: { name: "Device Only", definition: localDef },
      }),
    ).toBe(true);
    expect(
      await h.controller.saveCustomTheme({
        id: null,
        scope: "household",
        payload: { name: "Household Theme", definition: sharedDef },
      }),
    ).toBe(true);

    const cached = h.offlineSnapshots.get("dev:member_a:jar:jar-primary");
    expect(cached?.localCustomThemes?.map((item) => item.payload.name)).toEqual(["Device Only"]);
    expect(cached?.sharedCustomThemes?.map((item) => item.payload.name)).toEqual([
      "Household Theme",
    ]);

    const rawExport = h.controller.exportHouseholdJson();
    expect(rawExport).not.toBeNull();
    if (rawExport !== null) {
      const parsed: unknown = JSON.parse(rawExport);
      expect(parsed).toMatchObject({
        themes: {
          local: [{ name: "Device Only" }],
          household: [{ name: "Household Theme", createdBy: "member_a" }],
        },
      });
    }

    h.setOnline(false);
    expect(
      await h.controller.saveCustomTheme({
        id: null,
        scope: "household",
        payload: { name: "Blocked Offline", definition: sharedDef },
      }),
    ).toBe(false);
    expect(h.controller.getState().errorMessage).toContain("internet connection");

    expect(
      await h.controller.saveCustomTheme({
        id: null,
        scope: "local",
        payload: { name: "Allowed Offline", definition: localDef },
      }),
    ).toBe(true);
    expect(h.controller.getState().localCustomThemes).toHaveLength(2);

    h.controller.dispose();
  });
});

interface MultiJarStoreEntry {
  jar: JarSnapshot;
  members: JarMember[];
  quests: QuestSnapshot[];
  rules: HouseRuleSnapshot[];
  makeups: MakeupSnapshot[];
  rewards: RewardSnapshot[];
  redemptions: RedemptionSnapshot[];
  themes: CustomThemeSnapshot[];
  activity: ActivityEntry[];
}

function createMultiJarHarness(
  options: {
    readonly devMode?: boolean;
    readonly initialMember?: AuthenticatedMember;
  } = {},
) {
  const cipher = createWebCryptoCipher();
  const keys = new Map<string, Uint8Array>();
  const offlineSnapshots = new Map<string, OfflineWorkspaceSnapshot>();
  const queuedMutations = new Map<string, readonly QueuedOfflineMutation[]>();
  let lastMember: AuthenticatedMember | null = null;
  let lastActiveJarId: string | null = null;
  let online = true;
  let nowMs = 1_700_000_000_000;
  let idCounter = 0;
  let seqCounter = 0;

  let activeMember: AuthenticatedMember = options.initialMember ?? {
    slot: "member_a",
    devMode: options.devMode ?? true,
    memberId: "member_a",
    email: "parent@home.test",
    isAdmin: true,
    canCreateJars: true,
  };

  let instanceMembers: InstanceMember[] = [
    {
      id: "member_a",
      email: "parent@home.test",
      isAdmin: true,
      canCreateJars: true,
      invitedBy: null,
      createdAt: nowMs,
      revokedAt: null,
    },
    {
      id: "member_b",
      email: "kid-a@home.test",
      isAdmin: false,
      canCreateJars: false,
      invitedBy: "member_a",
      createdAt: nowMs,
      revokedAt: null,
    },
    {
      id: "member_charlie",
      email: "charlie@home.test",
      isAdmin: false,
      canCreateJars: false,
      invitedBy: "member_a",
      createdAt: nowMs,
      revokedAt: null,
    },
    {
      id: "member_partner",
      email: "partner@home.test",
      isAdmin: false,
      canCreateJars: true,
      invitedBy: "member_a",
      createdAt: nowMs,
      revokedAt: null,
    },
  ];

  const jars = new Map<string, MultiJarStoreEntry>();
  let liveCallbacks: LiveSyncCallbacks | null = null;
  let failNextCreateReward = false;
  let listJarsCalls = 0;
  let syncJarWorkspaceCalls = 0;
  let pushSubscriptions: PushSubscriptionRecord[] = [];
  const notifyPushCalls: {
    readonly eventId: string;
    readonly eventType: NotificationEventType;
    readonly encryptedEnvelope: CipherEnvelope;
    readonly jarId?: string;
  }[] = [];

  function nextId(): string {
    idCounter += 1;
    return `mj-id-${idCounter}`;
  }

  function toHouseholdSnapshot(jar: JarSnapshot): HouseholdSnapshot {
    return {
      assignerSlot: jar.ownerMemberId === "member_b" ? "member_b" : "member_a",
      balance: jar.balance,
      keyFingerprint: jar.keyFingerprint,
      encryptedProfile: jar.encryptedProfile,
      timezone: jar.timezone,
      pausedAt: jar.pausedAt,
      pinnedRewardId: jar.pinnedRewardId,
      version: jar.version,
      updatedAt: jar.updatedAt,
    };
  }

  function currentMemberId(): string {
    return activeMember.memberId ?? activeMember.slot;
  }

  function requireJarEntry(jarId = PRIMARY_JAR_ID): MultiJarStoreEntry {
    const entry = jars.get(jarId);
    if (entry === undefined) {
      throw new ApiHttpError("Not Found", 404, "NOT_FOUND");
    }
    return entry;
  }

  const api: ClientApiPort = {
    getDevMemberOverride: () => activeMember.slot,
    setDevMemberOverride(slot) {
      activeMember = {
        slot,
        devMode: activeMember.devMode,
        memberId: slot,
        email: slot === "member_a" ? "parent@home.test" : "kid-a@home.test",
        isAdmin: slot === "member_a",
        canCreateJars: slot === "member_a",
      };
    },
    getCurrentMember: () => Promise.resolve(activeMember),
    listMembers: () => Promise.resolve({ members: [...instanceMembers] }),
    inviteMember(req) {
      nowMs += 1000;
      const created: InstanceMember = {
        id: nextId(),
        email: req.email.trim().toLowerCase(),
        isAdmin: false,
        canCreateJars: req.canCreateJars ?? false,
        invitedBy: currentMemberId(),
        createdAt: nowMs,
        revokedAt: null,
      };
      instanceMembers = [...instanceMembers, created];
      return Promise.resolve({ member: created });
    },
    updateMemberPermissions(memberId, req) {
      const target = instanceMembers.find((m) => m.id === memberId);
      if (target === undefined) {
        return Promise.reject(new ApiHttpError("Not found", 404, "NOT_FOUND"));
      }
      const updated: InstanceMember = { ...target, canCreateJars: req.canCreateJars };
      instanceMembers = instanceMembers.map((m) => (m.id === memberId ? updated : m));
      return Promise.resolve({ member: updated });
    },
    revokeMember(memberId) {
      nowMs += 1000;
      const target = instanceMembers.find((m) => m.id === memberId);
      if (target === undefined) {
        return Promise.reject(new ApiHttpError("Not found", 404, "NOT_FOUND"));
      }
      const revoked: InstanceMember = { ...target, revokedAt: nowMs };
      instanceMembers = instanceMembers.map((m) => (m.id === memberId ? revoked : m));
      return Promise.resolve({ member: revoked });
    },
    listJars() {
      listJarsCalls += 1;
      const me = currentMemberId();
      const summaries: JarSummary[] = [];
      for (const entry of jars.values()) {
        const membership = entry.members.find((m) => m.memberId === me);
        if (membership !== undefined) {
          summaries.push({
            jar: entry.jar,
            role: membership.role,
            members: [...entry.members],
            pendingApprovalsCount: entry.quests.filter((q) => q.status === "pending_approval")
              .length,
          });
        }
      }
      return Promise.resolve({ jars: summaries });
    },
    createJar(req) {
      nowMs += 1000;
      const jarId = req.id ?? nextId();
      let earnerId = req.earnerMemberId;
      if (earnerId === undefined && req.earnerEmail !== undefined) {
        const normalized = req.earnerEmail.trim().toLowerCase();
        const existing = instanceMembers.find((m) => m.email === normalized);
        if (existing !== undefined) {
          earnerId = existing.id;
        } else {
          const invited: InstanceMember = {
            id: nextId(),
            email: normalized,
            isAdmin: false,
            canCreateJars: false,
            invitedBy: currentMemberId(),
            createdAt: nowMs,
            revokedAt: null,
          };
          instanceMembers = [...instanceMembers, invited];
          earnerId = invited.id;
        }
      }
      if (earnerId === undefined) {
        return Promise.reject(new ApiHttpError("Earner required", 400, "INVALID_INPUT"));
      }
      const jar: JarSnapshot = {
        id: jarId,
        ownerMemberId: currentMemberId(),
        earnerMemberId: earnerId,
        balance: 0,
        keyFingerprint: req.keyFingerprint,
        encryptedProfile: req.encryptedProfile,
        timezone: req.timezone,
        status: "active",
        pausedAt: null,
        pinnedRewardId: null,
        version: 1,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      const members: JarMember[] = [
        { jarId, memberId: currentMemberId(), role: "owner", createdAt: nowMs },
        { jarId, memberId: earnerId, role: "earner", createdAt: nowMs },
        ...(req.coOrganizerIds ?? []).map((id): JarMember => ({
          jarId,
          memberId: id,
          role: "organizer",
          createdAt: nowMs,
        })),
      ];
      jars.set(jarId, {
        jar,
        members,
        quests: [],
        rules: [],
        makeups: [],
        rewards: [],
        redemptions: [],
        themes: [],
        activity: [],
      });
      return Promise.resolve({ jar, role: "owner", members, pendingApprovalsCount: 0 });
    },
    archiveJar(jarId, archived) {
      nowMs += 1000;
      const entry = requireJarEntry(jarId);
      entry.jar = {
        ...entry.jar,
        status: archived ? "archived" : "active",
        version: entry.jar.version + 1,
        updatedAt: nowMs,
      };
      return Promise.resolve({ jar: entry.jar });
    },
    deleteJar(jarId) {
      requireJarEntry(jarId);
      jars.delete(jarId);
      return Promise.resolve({ deleted: true, jarId });
    },
    addJarMember(jarId, req) {
      nowMs += 1000;
      const entry = requireJarEntry(jarId);
      const targetId =
        req.memberId ??
        instanceMembers.find((m) => m.email === req.email?.trim().toLowerCase())?.id ??
        nextId();
      const added: JarMember = { jarId, memberId: targetId, role: "organizer", createdAt: nowMs };
      entry.members = [...entry.members, added];
      entry.jar = { ...entry.jar, version: entry.jar.version + 1, updatedAt: nowMs };
      return Promise.resolve({
        member: added,
        members: [...entry.members],
        version: entry.jar.version,
      });
    },
    removeJarMember(jarId, memberId) {
      nowMs += 1000;
      const entry = requireJarEntry(jarId);
      entry.members = entry.members.filter((m) => m.memberId !== memberId);
      entry.jar = { ...entry.jar, version: entry.jar.version + 1, updatedAt: nowMs };
      return Promise.resolve({
        removed: true,
        members: [...entry.members],
        version: entry.jar.version,
      });
    },
    syncJarWorkspace(jarId): Promise<JarSyncStateDto> {
      syncJarWorkspaceCalls += 1;
      const entry = requireJarEntry(jarId);
      const membership = entry.members.find((m) => m.memberId === currentMemberId());
      if (membership === undefined) {
        return Promise.reject(new ApiHttpError("Not Found", 404, "NOT_FOUND"));
      }
      return Promise.resolve({
        initialized: true,
        jar: entry.jar,
        role: membership.role,
        members: [...entry.members],
        household: toHouseholdSnapshot(entry.jar),
        quests: [...entry.quests],
        rules: [...entry.rules],
        makeups: [...entry.makeups],
        rewards: [...entry.rewards],
        redemptions: [...entry.redemptions],
        themes: [...entry.themes],
        activity: { entries: [...entry.activity], hasMore: false },
      });
    },
    syncWorkspace() {
      const primary = jars.get(PRIMARY_JAR_ID);
      if (primary === undefined) {
        return Promise.resolve({ initialized: false });
      }
      return Promise.resolve({
        initialized: true,
        household: toHouseholdSnapshot(primary.jar),
        quests: [...primary.quests],
        rules: [...primary.rules],
        makeups: [...primary.makeups],
        rewards: [...primary.rewards],
        redemptions: [...primary.redemptions],
        themes: [...primary.themes],
        activity: { entries: [...primary.activity], hasMore: false },
      });
    },
    initializeHousehold(req) {
      nowMs += 1000;
      const ownerId = req.assignerSlot === "member_b" ? "member_b" : "member_a";
      const earnerId = ownerId === "member_a" ? "member_b" : "member_a";
      const jar: JarSnapshot = {
        id: PRIMARY_JAR_ID,
        ownerMemberId: ownerId,
        earnerMemberId: earnerId,
        balance: 0,
        keyFingerprint: req.keyFingerprint,
        encryptedProfile: req.encryptedProfile,
        timezone: req.timezone,
        status: "active",
        pausedAt: null,
        pinnedRewardId: null,
        version: 1,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      jars.set(PRIMARY_JAR_ID, {
        jar,
        members: [
          { jarId: PRIMARY_JAR_ID, memberId: ownerId, role: "owner", createdAt: nowMs },
          { jarId: PRIMARY_JAR_ID, memberId: earnerId, role: "earner", createdAt: nowMs },
        ],
        quests: [],
        rules: [],
        makeups: [],
        rewards: [],
        redemptions: [],
        themes: [],
        activity: [],
      });
      return Promise.resolve({ initialized: true, household: toHouseholdSnapshot(jar) });
    },
    updateHouseholdProfile(req, jarId) {
      nowMs += 1000;
      const entry = requireJarEntry(jarId);
      entry.jar = {
        ...entry.jar,
        encryptedProfile: req.encryptedProfile,
        version: entry.jar.version + 1,
        updatedAt: nowMs,
      };
      return Promise.resolve({ initialized: true, household: toHouseholdSnapshot(entry.jar) });
    },
    setPauseMode(paused, jarId) {
      nowMs += 1000;
      const entry = requireJarEntry(jarId);
      entry.jar = {
        ...entry.jar,
        pausedAt: paused ? nowMs : null,
        version: entry.jar.version + 1,
        updatedAt: nowMs,
      };
      return Promise.resolve({ initialized: true, household: toHouseholdSnapshot(entry.jar) });
    },
    setPinnedReward(rewardId, jarId) {
      nowMs += 1000;
      const entry = requireJarEntry(jarId);
      entry.jar = {
        ...entry.jar,
        pinnedRewardId: rewardId,
        version: entry.jar.version + 1,
        updatedAt: nowMs,
      };
      return Promise.resolve({ initialized: true, household: toHouseholdSnapshot(entry.jar) });
    },
    swapRoles() {
      return Promise.reject(new Error("Unused"));
    },
    adjustPoints(req, jarId) {
      nowMs += 1000;
      seqCounter += 1;
      const entry = requireJarEntry(jarId);
      const delta = req.kind === "bonus" ? req.amount : -req.amount;
      entry.jar = {
        ...entry.jar,
        balance: entry.jar.balance + delta,
        version: entry.jar.version + 1,
        updatedAt: nowMs,
      };
      const act: ActivityEntry = {
        seq: seqCounter,
        id: req.entryId,
        entryType: req.kind === "bonus" ? "bonus_awarded" : "points_deducted",
        delta,
        balanceAfter: entry.jar.balance,
        actorSlot: activeMember.slot,
        actorMemberId: currentMemberId(),
        refId: null,
        encryptedMeta: req.encryptedMeta,
        createdAt: nowMs,
        reactions: [],
      };
      entry.activity = [act, ...entry.activity];
      return Promise.resolve({ household: toHouseholdSnapshot(entry.jar), entry: act });
    },
    reversePointAdjustment() {
      return Promise.reject(new Error("Unused"));
    },
    setActivityReaction() {
      return Promise.reject(new Error("Unused"));
    },
    listActivity(_l, _b, jarId) {
      const entry = requireJarEntry(jarId);
      return Promise.resolve({ entries: [...entry.activity], hasMore: false });
    },
    listQuests(_inc, jarId) {
      const entry = requireJarEntry(jarId);
      return Promise.resolve({ quests: [...entry.quests] });
    },
    createQuest(req, jarId) {
      nowMs += 1000;
      const entry = requireJarEntry(jarId);
      const quest: QuestSnapshot = {
        id: req.id,
        encryptedPayload: req.encryptedPayload,
        points: req.points,
        requiresApproval: req.requiresApproval,
        recurrence: req.recurrence,
        status: "open",
        currentCycleKey: "2023-11-14",
        streakCount: 0,
        lastCompletedCycle: null,
        pendingSubmissionId: null,
        pendingNoteEnc: null,
        lastRejectionNoteEnc: null,
        lastApprovalNoteEnc: null,
        sortOrder: entry.quests.length + 1,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      entry.quests = [...entry.quests, quest];
      entry.jar = { ...entry.jar, version: entry.jar.version + 1, updatedAt: nowMs };
      return Promise.resolve({ quest, version: entry.jar.version });
    },
    updateQuest() {
      return Promise.reject(new Error("Unused"));
    },
    archiveQuest() {
      return Promise.reject(new Error("Unused"));
    },
    completeQuest() {
      return Promise.reject(new Error("Unused"));
    },
    approveQuest() {
      return Promise.reject(new Error("Unused"));
    },
    rejectQuest() {
      return Promise.reject(new Error("Unused"));
    },
    listHouseRules(jarId) {
      const entry = requireJarEntry(jarId);
      return Promise.resolve({ rules: [...entry.rules] });
    },
    createHouseRule(req, jarId) {
      nowMs += 1000;
      const entry = requireJarEntry(jarId);
      const rule: HouseRuleSnapshot = {
        id: req.id,
        encryptedPayload: req.encryptedPayload,
        defaultBonusPoints: req.defaultBonusPoints,
        defaultDeductionPoints: req.defaultDeductionPoints,
        sortOrder: entry.rules.length + 1,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      entry.rules = [...entry.rules, rule];
      entry.jar = { ...entry.jar, version: entry.jar.version + 1, updatedAt: nowMs };
      return Promise.resolve({ rule, version: entry.jar.version });
    },
    updateHouseRule() {
      return Promise.reject(new Error("Unused"));
    },
    deleteHouseRule() {
      return Promise.reject(new Error("Unused"));
    },
    listMakeups(_inc, jarId) {
      const entry = requireJarEntry(jarId);
      return Promise.resolve({ makeups: [...entry.makeups] });
    },
    createMakeup() {
      return Promise.reject(new Error("Unused"));
    },
    submitMakeupDone() {
      return Promise.reject(new Error("Unused"));
    },
    signOffMakeup() {
      return Promise.reject(new Error("Unused"));
    },
    sendBackMakeup() {
      return Promise.reject(new Error("Unused"));
    },
    listShop(_inc, jarId) {
      const entry = requireJarEntry(jarId);
      return Promise.resolve({ rewards: [...entry.rewards], redemptions: [...entry.redemptions] });
    },
    createReward(req, jarId) {
      if (failNextCreateReward) {
        failNextCreateReward = false;
        return Promise.reject(new ApiHttpError("Simulated reward copy failure", 500, "INTERNAL"));
      }
      nowMs += 1000;
      const entry = requireJarEntry(jarId);
      const reward: RewardSnapshot = {
        id: req.id,
        encryptedPayload: req.encryptedPayload,
        cost: req.cost,
        stockRemaining: req.stockRemaining,
        cooldownHours: req.cooldownHours,
        lastRedeemedAt: null,
        active: true,
        sortOrder: entry.rewards.length + 1,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      entry.rewards = [...entry.rewards, reward];
      entry.jar = { ...entry.jar, version: entry.jar.version + 1, updatedAt: nowMs };
      return Promise.resolve({ reward, version: entry.jar.version });
    },
    updateReward() {
      return Promise.reject(new Error("Unused"));
    },
    redeemReward() {
      return Promise.reject(new Error("Unused"));
    },
    fulfillRedemption() {
      return Promise.reject(new Error("Unused"));
    },
    refundRedemption() {
      return Promise.reject(new Error("Unused"));
    },
    createCustomTheme() {
      return Promise.reject(new Error("Unused"));
    },
    updateCustomTheme() {
      return Promise.reject(new Error("Unused"));
    },
    deleteCustomTheme() {
      return Promise.reject(new Error("Unused"));
    },
    getPushConfig: () => Promise.resolve({ vapidPublicKey: "vapid-pub", configured: true }),
    listPushSubscriptions: () => Promise.resolve([...pushSubscriptions]),
    savePushSubscription(req) {
      const record: PushSubscriptionRecord = {
        id: nextId(),
        memberSlot: activeMember.slot,
        memberId: currentMemberId(),
        endpoint: req.endpoint,
        p256dh: req.p256dh,
        auth: req.auth,
        enabledEvents: [...req.enabledEvents],
        mutedJarIds: [...(req.mutedJarIds ?? [])],
        quietStartMinutes: req.quietStartMinutes,
        quietEndMinutes: req.quietEndMinutes,
        timezone: req.timezone,
        createdAt: nowMs,
        lastSeenAt: nowMs,
      };
      pushSubscriptions = pushSubscriptions.filter(
        (existing) => existing.endpoint !== req.endpoint,
      );
      pushSubscriptions.push(record);
      return Promise.resolve(record);
    },
    deletePushSubscription(endpoint) {
      pushSubscriptions = pushSubscriptions.filter((existing) => existing.endpoint !== endpoint);
      return Promise.resolve();
    },
    notifyPush(req, jarId) {
      notifyPushCalls.push({
        eventId: req.eventId,
        eventType: req.eventType,
        encryptedEnvelope: req.encryptedEnvelope,
        ...(jarId !== undefined ? { jarId } : {}),
      });
      return Promise.resolve({ sent: 1, pruned: 0, skipped: 0 });
    },
  };

  const controller = createAppController({
    api,
    cipher,
    keyStore: {
      loadKey: (scope) => Promise.resolve(keys.get(scope) ?? null),
      saveKey: (scope, rawKey) => {
        keys.set(scope, new Uint8Array(rawKey));
        return Promise.resolve();
      },
      clearKey: (scope) => {
        keys.delete(scope);
        return Promise.resolve();
      },
    },
    liveSync: {
      connect: (callbacks) => {
        liveCallbacks = callbacks;
        callbacks.onStatusChange(true);
        return () => {
          liveCallbacks = null;
        };
      },
    },
    offlineCache: {
      saveLastMember: (member) => {
        lastMember = member;
      },
      loadLastMember: () => lastMember,
      saveActiveJarId: (jarId) => {
        lastActiveJarId = jarId;
      },
      loadActiveJarId: () => lastActiveJarId,
      save: (scope, _rawKey, snapshot) => {
        offlineSnapshots.set(scope, snapshot);
        return Promise.resolve();
      },
      load: (scope) => Promise.resolve(offlineSnapshots.get(scope) ?? null),
      clear: (scope) => {
        offlineSnapshots.delete(scope);
        return Promise.resolve();
      },
    },
    offlineQueue: {
      load: (scope) => Promise.resolve(queuedMutations.get(scope) ?? []),
      save: (scope, _rawKey, items) => {
        if (items.length === 0) {
          queuedMutations.delete(scope);
        } else {
          queuedMutations.set(scope, [...items]);
        }
        return Promise.resolve();
      },
      clear: (scope) => {
        queuedMutations.delete(scope);
        return Promise.resolve();
      },
    },
    cacheMaintenance: {
      clearAppCachesAndReload: () => Promise.resolve(),
    },
    onlineStatus: {
      isOnline: () => online,
      subscribe: () => () => undefined,
    },
    themeStore: {
      load: () => DEFAULT_THEME_PREFERENCE,
      save: () => undefined,
      apply: () => undefined,
      loadSelection: () => ({
        kind: "builtin",
        preset: DEFAULT_THEME_PREFERENCE.preset,
        mode: DEFAULT_THEME_PREFERENCE.mode,
      }),
      saveSelection: () => undefined,
      loadLocalThemes: () => [],
      saveLocalThemes: () => undefined,
      applyDefinition: () => undefined,
    },
    privacyLockService: createPrivacyLockService({
      load: () => Promise.resolve(DEFAULT_PRIVACY_LOCK_CONFIG),
      save: () => Promise.resolve(),
      generateSaltHex: () => "00112233445566778899aabbccddeeff",
      hashPin: (pin, saltHex) => Promise.resolve(`hash:${saltHex}:${pin}`),
    }),
    discreetStore: {
      load: () => Promise.resolve(DEFAULT_DISCREET_CONFIG),
      save: () => Promise.resolve(),
    },
    qrGenerator: {
      toDataUrl: (payload) => Promise.resolve(`data:image/png;base64,${payload}`),
    },
    platform: {
      isIosNonStandalone: () => false,
      detectTimezone: () => "UTC",
      getAppVersion: () => "1.0.0",
    },
    createId: nextId,
    now: () => nowMs,
  });

  return {
    controller,
    cipher,
    jars,
    keys,
    offlineSnapshots,
    queuedMutations,
    notifyPushCalls,
    getPushSubscriptions: () => [...pushSubscriptions],
    getListJarsCalls: () => listJarsCalls,
    getSyncJarWorkspaceCalls: () => syncJarWorkspaceCalls,
    setLastActiveJarId(jarId: string | null) {
      lastActiveJarId = jarId;
    },
    setOnline(next: boolean) {
      online = next;
    },
    setActiveMember(member: AuthenticatedMember) {
      activeMember = member;
    },
    emitLiveEvent(event: LiveSyncEvent) {
      liveCallbacks?.onEvent(event);
    },
    emitLiveRevoked() {
      liveCallbacks?.onMembershipRevoked();
    },
    emitLiveResume() {
      liveCallbacks?.onResume();
    },
    setFailNextCreateReward(fail: boolean) {
      failNextCreateReward = fail;
    },
  };
}

describe("Multi-Jar keystore, per-Jar AAD, Copy-from-Jar, and governance (#65)", () => {
  it("migrates legacy household-key seamlessly to jar:jar-primary without re-pairing", async () => {
    const h = createMultiJarHarness({
      devMode: false,
      initialMember: {
        slot: "member_a",
        devMode: false,
        memberId: "member_a",
        email: "parent@home.test",
        isAdmin: true,
        canCreateJars: true,
      },
    });
    const legacyKey = h.cipher.generateRawKey();
    const fingerprint = await h.cipher.computeFingerprint(legacyKey);
    const encryptedProfile = await h.cipher.encryptJson(
      legacyKey,
      { entity: "household", id: "primary", field: "profile" },
      { ...DEFAULT_HOUSEHOLD_PROFILE, memberAName: "LegacyParent", memberBName: "LegacyKid" },
    );

    h.keys.set("household-key", legacyKey);
    h.jars.set(PRIMARY_JAR_ID, {
      jar: {
        id: PRIMARY_JAR_ID,
        ownerMemberId: "member_a",
        earnerMemberId: "member_b",
        balance: 42,
        keyFingerprint: fingerprint,
        encryptedProfile,
        timezone: "UTC",
        status: "active",
        pausedAt: null,
        pinnedRewardId: null,
        version: 1,
        createdAt: 1000,
        updatedAt: 1000,
      },
      members: [
        { jarId: PRIMARY_JAR_ID, memberId: "member_a", role: "owner", createdAt: 1000 },
        { jarId: PRIMARY_JAR_ID, memberId: "member_b", role: "earner", createdAt: 1000 },
      ],
      quests: [],
      rules: [],
      makeups: [],
      rewards: [],
      redemptions: [],
      themes: [],
      activity: [],
    });

    await h.controller.start();
    const state = h.controller.getState();
    expect(state.session?.kind).toBe("ready");
    if (state.session?.kind === "ready") {
      expect(state.session.profile.memberAName).toBe("LegacyParent");
      expect(state.session.household.balance).toBe(42);
    }
    expect(state.activeJarId).toBe(PRIMARY_JAR_ID);
    expect(state.jars[0]?.needsPairing).toBe(false);
    h.controller.dispose();
  });

  it("isolates per-Jar keys and offline caches when creating and switching between Jars", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    expect(
      await h.controller.initializeHousehold("member_a", {
        ...DEFAULT_HOUSEHOLD_PROFILE,
        memberAName: "Parent",
        memberBName: "Alice",
      }),
    ).toBe(true);
    expect(
      await h.controller.adjustPoints({ kind: "bonus", amount: 15, note: "Alice bonus" }),
    ).toBe(true);
    const keyPrimary = h.controller.getRecoveryKey();

    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: {
        ...DEFAULT_HOUSEHOLD_PROFILE,
        memberAName: "Parent",
        memberBName: "Charlie",
        currencyName: "Coins",
        currencyEmoji: "🪙",
      },
    });
    expect(created).not.toBeNull();
    const jarBId = created?.jarId ?? "";
    expect(jarBId.length).toBeGreaterThan(0);
    expect(created?.backupCode).not.toBe(keyPrimary);
    expect(h.keys.has(`dev:member_a:jar:${PRIMARY_JAR_ID}`)).toBe(true);
    expect(h.keys.has(`dev:member_a:jar:${jarBId}`)).toBe(true);

    expect(
      await h.controller.adjustPoints({ kind: "bonus", amount: 30, note: "Charlie bonus" }),
    ).toBe(true);

    h.setOnline(false);
    await h.controller.selectJar(PRIMARY_JAR_ID);
    expect(h.controller.getState().activeJarId).toBe(PRIMARY_JAR_ID);
    const cachedPrimary = h.controller.getState().session;
    expect(cachedPrimary?.kind).toBe("ready");
    if (cachedPrimary?.kind === "ready") {
      expect(cachedPrimary.profile.memberBName).toBe("Alice");
      expect(cachedPrimary.household.balance).toBe(15);
    }

    await h.controller.selectJar(jarBId);
    expect(h.controller.getState().activeJarId).toBe(jarBId);
    const cachedB = h.controller.getState().session;
    expect(cachedB?.kind).toBe("ready");
    if (cachedB?.kind === "ready") {
      expect(cachedB.profile.memberBName).toBe("Charlie");
      expect(cachedB.household.balance).toBe(30);
    }

    h.controller.dispose();
  });

  it("opens needs_pairing scoped to an unpaired invited Jar's fingerprint and rejects wrong Jar keys", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const primaryKey = h.controller.getRecoveryKey() ?? "";

    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      coOrganizerIds: ["member_partner"],
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
    });
    expect(created).not.toBeNull();
    const jarBId = created?.jarId ?? "";
    const jarBKey = created?.backupCode ?? "";

    h.setActiveMember({
      slot: "member_a",
      devMode: true,
      memberId: "member_charlie",
      email: "charlie@home.test",
      isAdmin: false,
      canCreateJars: false,
    });
    await h.controller.start();

    expect(h.controller.getState().activeJarId).toBe(jarBId);
    expect(h.controller.getState().session?.kind).toBe("needs_pairing");
    expect(h.controller.getState().jars[0]?.needsPairing).toBe(true);

    expect(await h.controller.pairWithKeyInput(primaryKey)).toBe(false);
    expect(h.controller.getState().session?.kind).toBe("needs_pairing");

    expect(await h.controller.pairWithKeyInput(jarBKey)).toBe(true);
    const unlocked = h.controller.getState().session;
    expect(unlocked?.kind).toBe("ready");
    if (unlocked?.kind === "ready") {
      expect(unlocked.profile.memberBName).toBe("Charlie");
    }

    h.controller.dispose();
  });

  it("copies Tasks, House Rules, and Rewards from an existing Jar by re-encrypting under the new Jar key and AAD", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    expect(
      await h.controller.saveQuest(null, {
        title: "Feed the Dog",
        description: "Morning bowl",
        points: 10,
        requiresApproval: true,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);
    expect(
      await h.controller.saveHouseRule(null, {
        title: "Kind Words",
        detail: "Speak gently",
        defaultBonusPoints: 5,
        defaultDeductionPoints: 5,
      }),
    ).toBe(true);
    expect(
      await h.controller.saveReward(null, {
        title: "Extra Story",
        description: "One extra chapter",
        cost: 20,
        stockRemaining: 2,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);

    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
      copyFrom: {
        sourceJarId: PRIMARY_JAR_ID,
        copyTasks: true,
        copyRules: true,
        copyRewards: true,
      },
    });
    expect(created).not.toBeNull();
    const jarBId = created?.jarId ?? "";

    const stateB = h.controller.getState();
    expect(stateB.activeJarId).toBe(jarBId);
    expect(stateB.questItems.map((q) => q.payload.title)).toEqual(["Feed the Dog"]);
    expect(stateB.ruleItems.map((r) => r.payload.title)).toEqual(["Kind Words"]);
    expect(stateB.rewardItems.map((r) => r.payload.title)).toEqual(["Extra Story"]);

    const sourceKey = h.keys.get(`dev:member_a:jar:${PRIMARY_JAR_ID}`);
    const copiedQuest = h.jars.get(jarBId)?.quests[0];
    expect(sourceKey).toBeDefined();
    expect(copiedQuest).toBeDefined();
    if (sourceKey !== undefined && copiedQuest !== undefined) {
      await expect(
        h.cipher.decryptJson(
          sourceKey,
          { entity: "quest", id: copiedQuest.id, field: "payload", jarId: PRIMARY_JAR_ID },
          copiedQuest.encryptedPayload,
        ),
      ).rejects.toThrow();
      await expect(
        h.cipher.decryptJson(
          sourceKey,
          { entity: "quest", id: copiedQuest.id, field: "payload", jarId: jarBId },
          copiedQuest.encryptedPayload,
        ),
      ).rejects.toThrow();
    }

    h.controller.dispose();
  });

  it("blocks mutations on archived Jars and supports Co-Organizer, Admin member, and Jar delete governance", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
    });
    const jarBId = created?.jarId ?? "";

    expect(await h.controller.addCoOrganizer(jarBId, { memberId: "member_partner" })).toBe(true);
    expect(
      h.controller
        .getState()
        .activeJarSummary?.members.some((m) => m.memberId === "member_partner"),
    ).toBe(true);
    expect(await h.controller.removeCoOrganizer(jarBId, "member_partner")).toBe(true);
    expect(
      h.controller
        .getState()
        .activeJarSummary?.members.some((m) => m.memberId === "member_partner"),
    ).toBe(false);

    expect(
      await h.controller.adjustPoints({ kind: "bonus", amount: 5, note: "Before archive" }),
    ).toBe(true);
    expect(h.controller.getState().undoableAdjustment).not.toBeNull();

    expect(await h.controller.setJarArchived(jarBId, true)).toBe(true);
    expect(h.controller.getState().activeJarSummary?.jar.status).toBe("archived");
    expect(h.controller.getState().undoableAdjustment).toBeNull();
    expect(await h.controller.adjustPoints({ kind: "bonus", amount: 5, note: "Blocked" })).toBe(
      false,
    );
    expect(h.controller.getState().errorMessage).toContain("archived");
    expect(
      await h.controller.saveQuest(null, {
        title: "Blocked Task",
        description: "",
        points: 5,
        requiresApproval: false,
        recurrence: { type: "none" },
      }),
    ).toBe(false);

    expect(await h.controller.setJarArchived(jarBId, false)).toBe(true);
    expect(await h.controller.adjustPoints({ kind: "bonus", amount: 5, note: "Restored" })).toBe(
      true,
    );

    expect(
      await h.controller.inviteInstanceMember({ email: "grandma@home.test", canCreateJars: false }),
    ).toBe(true);
    const invited = h.controller
      .getState()
      .instanceMembers.find((m) => m.email === "grandma@home.test");
    expect(invited).toBeDefined();
    if (invited !== undefined) {
      expect(await h.controller.setMemberCanCreateJars(invited.id, true)).toBe(true);
      expect(
        h.controller.getState().instanceMembers.find((m) => m.id === invited.id)?.canCreateJars,
      ).toBe(true);
      expect(await h.controller.revokeInstanceMember(invited.id)).toBe(true);
      expect(
        h.controller.getState().instanceMembers.find((m) => m.id === invited.id)?.revokedAt,
      ).not.toBeNull();
    }

    expect(await h.controller.deleteJar(jarBId)).toBe(true);
    expect(h.keys.has(`dev:member_a:jar:${jarBId}`)).toBe(false);
    expect(h.controller.getState().activeJarId).toBe(PRIMARY_JAR_ID);

    h.controller.dispose();
  });

  it("enters no_jars and allows creating a new Jar after revoking the only earner and deleting the only Jar", async () => {
    const h = createMultiJarHarness({ devMode: false });
    await h.controller.start();
    expect(await h.controller.initializeHousehold("member_a")).toBe(true);
    expect(h.controller.getState().session?.kind).toBe("ready");

    // Revoke every non-admin member (including member_b)
    expect(await h.controller.revokeInstanceMember("member_b")).toBe(true);
    expect(await h.controller.revokeInstanceMember("member_charlie")).toBe(true);
    expect(await h.controller.revokeInstanceMember("member_partner")).toBe(true);

    // Delete the sole Jar
    expect(await h.controller.deleteJar(PRIMARY_JAR_ID)).toBe(true);
    expect(h.controller.getState().jars).toHaveLength(0);
    expect(h.controller.getState().session?.kind).toBe("no_jars");

    // Create a brand-new Jar by inviting a new earner email
    const created = await h.controller.createNewJar({
      earnerEmail: "fresh-earner@home.test",
      profile: {
        ...DEFAULT_HOUSEHOLD_PROFILE,
        memberAName: "Alex",
        memberBName: "Taylor",
      },
    });
    expect(created).not.toBeNull();
    expect(h.controller.getState().session?.kind).toBe("ready");
    expect(h.controller.getState().jars).toHaveLength(1);
    expect(h.controller.getState().activeJarId).toBe(created?.jarId);

    h.controller.dispose();
  });

  it("discovers a newly assigned Jar on silent refresh from no_jars without falling into jar-primary needs_pairing", async () => {
    const h = createMultiJarHarness({
      devMode: false,
      initialMember: {
        slot: "member_a",
        devMode: false,
        memberId: "member_charlie",
        email: "charlie@home.test",
        isAdmin: false,
        canCreateJars: false,
      },
    });
    const primaryKey = h.cipher.generateRawKey();
    const primaryFp = await h.cipher.computeFingerprint(primaryKey);
    const primaryProfile = await h.cipher.encryptJson(
      primaryKey,
      { entity: "household", id: "primary", field: "profile", jarId: PRIMARY_JAR_ID },
      DEFAULT_HOUSEHOLD_PROFILE,
    );
    h.jars.set(PRIMARY_JAR_ID, {
      jar: {
        id: PRIMARY_JAR_ID,
        ownerMemberId: "member_a",
        earnerMemberId: "member_b",
        balance: 0,
        keyFingerprint: primaryFp,
        encryptedProfile: primaryProfile,
        timezone: "UTC",
        status: "active",
        pausedAt: null,
        pinnedRewardId: null,
        version: 1,
        createdAt: 1000,
        updatedAt: 1000,
      },
      members: [
        { jarId: PRIMARY_JAR_ID, memberId: "member_a", role: "owner", createdAt: 1000 },
        { jarId: PRIMARY_JAR_ID, memberId: "member_b", role: "earner", createdAt: 1000 },
      ],
      quests: [],
      rules: [],
      makeups: [],
      rewards: [],
      redemptions: [],
      themes: [],
      activity: [],
    });

    await h.controller.start();
    expect(h.controller.getState().session?.kind).toBe("no_jars");
    expect(h.controller.getState().jars).toHaveLength(0);

    // Silent refresh while still having no Jars must remain in no_jars (never jar-primary needs_pairing)
    h.emitLiveResume();
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(h.controller.getState().session?.kind).toBe("no_jars");

    // Organizer now assigns a dedicated Jar to Charlie
    const charlieJarId = "jar-charlie";
    const charlieKey = h.cipher.generateRawKey();
    const charlieFp = await h.cipher.computeFingerprint(charlieKey);
    const charlieProfile = await h.cipher.encryptJson(
      charlieKey,
      { entity: "household", id: "primary", field: "profile", jarId: charlieJarId },
      { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
    );
    h.jars.set(charlieJarId, {
      jar: {
        id: charlieJarId,
        ownerMemberId: "member_a",
        earnerMemberId: "member_charlie",
        balance: 0,
        keyFingerprint: charlieFp,
        encryptedProfile: charlieProfile,
        timezone: "UTC",
        status: "active",
        pausedAt: null,
        pinnedRewardId: null,
        version: 1,
        createdAt: 2000,
        updatedAt: 2000,
      },
      members: [
        { jarId: charlieJarId, memberId: "member_a", role: "owner", createdAt: 2000 },
        { jarId: charlieJarId, memberId: "member_charlie", role: "earner", createdAt: 2000 },
      ],
      quests: [],
      rules: [],
      makeups: [],
      rewards: [],
      redemptions: [],
      themes: [],
      activity: [],
    });

    h.emitLiveResume();
    await new Promise((resolve) => setTimeout(resolve, 25));

    const discovered = h.controller.getState();
    expect(discovered.activeJarId).toBe(charlieJarId);
    expect(discovered.session?.kind).toBe("needs_pairing");
    expect(discovered.jars.map((item) => item.jar.id)).toEqual([charlieJarId]);
    if (discovered.session?.kind === "needs_pairing") {
      expect(discovered.session.household.keyFingerprint).toBe(charlieFp);
    }

    h.controller.dispose();
  });

  it("isolates Copy-from-Jar failures and key mismatches while still returning the new Jar backup code and switching to it", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    expect(
      await h.controller.saveQuest(null, {
        title: "Make Bed",
        description: "Morning tidy",
        points: 10,
        requiresApproval: false,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);
    expect(
      await h.controller.saveReward(null, {
        title: "Movie Night",
        description: "Pick the film",
        cost: 30,
        stockRemaining: null,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);

    // 1. Mid-copy request failure: Jar is still created, switched to, backupCode returned, warning surfaced
    h.setFailNextCreateReward(true);
    const createdWithPartialFail = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
      copyFrom: {
        sourceJarId: PRIMARY_JAR_ID,
        copyTasks: true,
        copyRules: false,
        copyRewards: true,
      },
    });
    expect(createdWithPartialFail).not.toBeNull();
    const partialJarId = createdWithPartialFail?.jarId ?? "";
    expect(partialJarId.length).toBeGreaterThan(0);
    expect((createdWithPartialFail?.backupCode ?? "").length).toBeGreaterThan(20);
    expect(h.controller.getState().activeJarId).toBe(partialJarId);
    expect(h.controller.getState().session?.kind).toBe("ready");
    expect(h.controller.getState().questItems.map((q) => q.payload.title)).toEqual(["Make Bed"]);
    expect(h.controller.getState().rewardItems).toHaveLength(0);
    expect(h.controller.getState().errorMessage).toContain("Jar created");
    expect(h.controller.getState().justInitialized).toBe(false);

    // 2. Source Jar key mismatch: skip copying without writing garbage, still return new Jar & warning
    const wrongKey = h.cipher.generateRawKey();
    h.keys.set(`dev:member_a:jar:${PRIMARY_JAR_ID}`, wrongKey);
    const createdWithMismatch = await h.controller.createNewJar({
      earnerMemberId: "member_partner",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Partner" },
      copyFrom: {
        sourceJarId: PRIMARY_JAR_ID,
        copyTasks: true,
        copyRules: false,
        copyRewards: true,
      },
    });
    expect(createdWithMismatch).not.toBeNull();
    const mismatchJarId = createdWithMismatch?.jarId ?? "";
    expect(h.controller.getState().activeJarId).toBe(mismatchJarId);
    expect(h.controller.getState().session?.kind).toBe("ready");
    expect(h.controller.getState().questItems).toHaveLength(0);
    expect(h.controller.getState().rewardItems).toHaveLength(0);
    expect(h.controller.getState().errorMessage).toContain("key did not match");

    h.controller.dispose();
  });
});

describe("Per-Jar live sync, push scoping, deep-links, and per-Jar mute (#66)", () => {
  it("prioritizes ?jar=<jarId> initial deep-link over persisted activeJarId and falls back cleanly when unknown", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a", {
      ...DEFAULT_HOUSEHOLD_PROFILE,
      memberBName: "KidA",
    });

    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
    });
    const charlieJarId = created?.jarId ?? "";
    expect(charlieJarId.length).toBeGreaterThan(0);

    await h.controller.selectJar(PRIMARY_JAR_ID);
    expect(h.controller.getState().activeJarId).toBe(PRIMARY_JAR_ID);

    await h.controller.start(charlieJarId);
    const afterDeepLink = h.controller.getState();
    expect(afterDeepLink.activeJarId).toBe(charlieJarId);
    expect(afterDeepLink.session?.kind).toBe("ready");
    if (afterDeepLink.session?.kind === "ready") {
      expect(afterDeepLink.session.profile.memberBName).toBe("Charlie");
    }

    h.setLastActiveJarId(charlieJarId);
    await h.controller.start("jar-does-not-exist");
    expect(h.controller.getState().activeJarId).toBe(charlieJarId);

    h.controller.dispose();
  });

  it("refreshes active Jar on active jar_updated and refreshes only Jar summaries on background jar_updated", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a", {
      ...DEFAULT_HOUSEHOLD_PROFILE,
      memberBName: "KidA",
    });
    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
    });
    const charlieJarId = created?.jarId ?? "";

    await h.controller.selectJar(PRIMARY_JAR_ID);
    const primaryBefore = h.jars.get(PRIMARY_JAR_ID);
    const charlieBefore = h.jars.get(charlieJarId);
    expect(primaryBefore).toBeDefined();
    expect(charlieBefore).toBeDefined();
    if (primaryBefore === undefined || charlieBefore === undefined) {
      throw new Error("Expected both jars to exist");
    }

    const syncCallsBeforeBg = h.getSyncJarWorkspaceCalls();
    const listCallsBeforeBg = h.getListJarsCalls();

    charlieBefore.jar = {
      ...charlieBefore.jar,
      balance: 42,
      version: charlieBefore.jar.version + 1,
    };
    charlieBefore.quests = [
      {
        id: "q-pending-bg",
        encryptedPayload: { v: 1, iv: "aXY", ct: "Y3Q" },
        points: 10,
        requiresApproval: true,
        recurrence: { type: "none" },
        status: "pending_approval",
        currentCycleKey: "2023-11-14",
        streakCount: 0,
        lastCompletedCycle: null,
        pendingSubmissionId: "sub-1",
        pendingNoteEnc: null,
        lastRejectionNoteEnc: null,
        lastApprovalNoteEnc: null,
        sortOrder: 1,
        createdAt: 1000,
        updatedAt: 2000,
      },
    ];

    h.emitLiveEvent({
      type: "jar_updated",
      jarId: charlieJarId,
      version: charlieBefore.jar.version,
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(h.getListJarsCalls()).toBe(listCallsBeforeBg + 1);
    expect(h.getSyncJarWorkspaceCalls()).toBe(syncCallsBeforeBg);
    expect(h.controller.getState().activeJarId).toBe(PRIMARY_JAR_ID);
    const updatedCharlieSummary = h.controller
      .getState()
      .jars.find((item) => item.jar.id === charlieJarId);
    expect(updatedCharlieSummary?.jar.balance).toBe(42);
    expect(updatedCharlieSummary?.pendingApprovalsCount).toBe(1);

    const listCallsAfterBg = h.getListJarsCalls();
    h.emitLiveEvent({
      type: "jar_updated",
      jarId: charlieJarId,
      version: charlieBefore.jar.version,
    });
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(h.getListJarsCalls()).toBe(listCallsAfterBg);

    primaryBefore.jar = {
      ...primaryBefore.jar,
      balance: 77,
      version: primaryBefore.jar.version + 1,
    };
    h.emitLiveEvent({
      type: "jar_updated",
      jarId: PRIMARY_JAR_ID,
      version: primaryBefore.jar.version,
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(h.getSyncJarWorkspaceCalls()).toBe(syncCallsBeforeBg + 1);
    const afterActiveUpdate = h.controller.getState();
    if (afterActiveUpdate.session?.kind === "ready") {
      expect(afterActiveUpdate.session.household.balance).toBe(77);
    }

    h.controller.dispose();
  });

  it("handles membership_updated when active Jar is removed (switches to remaining Jar or no_jars) and handles 4003 revocation", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a", {
      ...DEFAULT_HOUSEHOLD_PROFILE,
      memberBName: "KidA",
    });
    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
    });
    const charlieJarId = created?.jarId ?? "";
    expect(h.controller.getState().activeJarId).toBe(charlieJarId);

    h.jars.delete(charlieJarId);
    h.emitLiveEvent({ type: "membership_updated" });
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(h.controller.getState().activeJarId).toBe(PRIMARY_JAR_ID);
    expect(h.controller.getState().session?.kind).toBe("ready");
    expect(h.controller.getState().jars.map((j) => j.jar.id)).toEqual([PRIMARY_JAR_ID]);

    h.jars.delete(PRIMARY_JAR_ID);
    h.emitLiveEvent({ type: "membership_updated" });
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(h.controller.getState().session?.kind).toBe("no_jars");
    expect(h.controller.getState().jars).toEqual([]);

    h.emitLiveRevoked();
    expect(h.controller.getState().member).toBeNull();
    expect(h.controller.getState().session).toBeNull();
    expect(h.controller.getState().liveConnected).toBe(false);
    expect(h.controller.getState().errorMessage).toContain("revoked");

    h.controller.dispose();
  });

  it("dispatches Jar-scoped encrypted push with active jarId and Jar-scoped push AAD", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
    });
    const charlieJarId = created?.jarId ?? "";
    expect(h.controller.getState().activeJarId).toBe(charlieJarId);

    const charlieKey = h.keys.get(`dev:member_a:jar:${charlieJarId}`);
    expect(charlieKey).toBeDefined();
    if (charlieKey === undefined) {
      throw new Error("Expected Charlie Jar key in keystore");
    }

    expect(
      await h.controller.adjustPoints({
        kind: "bonus",
        amount: 15,
        note: "Great reading",
      }),
    ).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 25));

    const adjustPush = h.notifyPushCalls.find((call) => call.eventType === "points_adjusted");
    expect(adjustPush).toBeDefined();
    expect(adjustPush?.jarId).toBe(charlieJarId);
    if (adjustPush !== undefined) {
      const decrypted = await h.cipher.decryptJson(
        charlieKey,
        pushPayloadAad(adjustPush.eventId, charlieJarId),
        adjustPush.encryptedEnvelope,
      );
      expect(decrypted).toEqual({
        title: "⭐ +15 Stars",
        body: "Great reading",
        url: "/",
      });
      await expect(
        h.cipher.decryptJson(
          charlieKey,
          pushPayloadAad(adjustPush.eventId),
          adjustPush.encryptedEnvelope,
        ),
      ).rejects.toThrow();
    }

    const testResult = await h.controller.sendTestPush();
    expect(testResult.sent).toBe(1);
    const testPush = h.notifyPushCalls.find((call) => call.eventType === "test_push");
    expect(testPush).toBeDefined();
    expect(testPush?.jarId).toBe(charlieJarId);
    if (testPush !== undefined) {
      const decryptedTest = await h.cipher.decryptJson(
        charlieKey,
        pushPayloadAad(testPush.eventId, charlieJarId),
        testPush.encryptedEnvelope,
      );
      expect(decryptedTest).toEqual({
        title: "⭐ Starjar Test",
        body: "End-to-end encrypted push decrypted locally on your device.",
        url: "/",
      });
    }

    h.controller.dispose();
  });

  it("toggles per-Jar push mute via savePushSubscription while preserving global events and quiet hours", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
    });
    const charlieJarId = created?.jarId ?? "";

    await expect(h.controller.toggleJarPushMute(charlieJarId)).rejects.toThrow("not enabled");

    const endpoint = "https://push.example.test/multi-jar-device";
    await h.controller.savePushSubscription({
      endpoint,
      p256dh: "p256dh-key",
      auth: "auth-key",
      enabledEvents: ["quest_submitted", "points_adjusted"],
      quietHours: {
        quietStartMinutes: 1320,
        quietEndMinutes: 420,
        timezone: "UTC",
      },
    });

    const muted = await h.controller.toggleJarPushMute(charlieJarId);
    expect(muted).toEqual([charlieJarId]);

    await h.controller.savePushSubscription({
      endpoint,
      p256dh: "p256dh-key",
      auth: "auth-key",
      enabledEvents: ["quest_submitted", "points_adjusted"],
      quietHours: {
        quietStartMinutes: 1320,
        quietEndMinutes: 420,
        timezone: "UTC",
      },
    });

    const prefsAfterMute = await h.controller.getActivePushPreferences(endpoint);
    expect(prefsAfterMute.mutedJarIds).toEqual([charlieJarId]);
    expect(prefsAfterMute.enabledEvents).toEqual(["quest_submitted", "points_adjusted"]);
    expect(prefsAfterMute.quietHours).toEqual({
      quietStartMinutes: 1320,
      quietEndMinutes: 420,
      timezone: "UTC",
    });

    const unmuted = await h.controller.toggleJarPushMute(charlieJarId, endpoint);
    expect(unmuted).toEqual([]);
    expect((await h.controller.getActivePushPreferences(endpoint)).mutedJarIds).toEqual([]);

    h.controller.dispose();
  });

  it("lets an Organizer preview as Earner in read-only mode, blocks all mutations online and offline, and denies Earners", async () => {
    const h = createTestHarness();
    await h.controller.start();
    expect(h.controller.setPreviewAsEarner(true)).toBe(false);

    expect(await h.controller.initializeHousehold("member_a")).toBe(true);
    const recoveryKey = h.controller.getRecoveryKey() ?? "";

    expect(
      await h.controller.saveQuest(null, {
        title: "Make bed",
        description: "",
        points: 10,
        requiresApproval: true,
        recurrence: { type: "daily" },
      }),
    ).toBe(true);
    expect(
      await h.controller.saveReward(null, {
        title: "Pick Movie Night",
        description: "",
        cost: 20,
        stockRemaining: null,
        cooldownHours: null,
        active: true,
      }),
    ).toBe(true);
    expect(await h.controller.adjustPoints({ kind: "bonus", amount: 30, note: "Starter" })).toBe(
      true,
    );

    const quest = h.controller.getState().questItems[0];
    const reward = h.controller.getState().rewardItems[0];
    const activityEntry = h.controller.getState().activityItems[0];
    expect(quest).toBeDefined();
    expect(reward).toBeDefined();
    expect(activityEntry).toBeDefined();
    if (quest === undefined || reward === undefined || activityEntry === undefined) {
      return;
    }

    expect(h.controller.setPreviewAsEarner(true)).toBe(true);
    expect(h.controller.getState().previewAsEarner).toBe(true);
    expect(h.controller.getState().previewNotice).toBeNull();

    const sessionBefore = h.controller.getState().session;
    const versionBefore = sessionBefore?.kind === "ready" ? sessionBefore.household.version : -1;
    const balanceBefore = sessionBefore?.kind === "ready" ? sessionBefore.household.balance : -1;
    const activityCountBefore = h.backend.activity.length;

    expect(await h.controller.completeQuest(quest, "Done!")).toBe(false);
    expect(h.controller.getState().previewNotice).toBe(
      "Preview mode is read-only. Exit preview to make changes.",
    );

    h.controller.dismissPreviewNotice();
    expect(h.controller.getState().previewNotice).toBeNull();
    expect(h.controller.getState().previewAsEarner).toBe(true);

    expect(await h.controller.redeemReward(reward)).toBe(false);
    expect(h.controller.getState().previewNotice).toBe(
      "Preview mode is read-only. Exit preview to make changes.",
    );
    expect(await h.controller.pinGoalReward(reward.reward.id)).toBe(false);
    expect(await h.controller.reactToActivity(activityEntry.entry.id, "❤️")).toBe(false);
    expect(await h.controller.adjustPoints({ kind: "bonus", amount: 5, note: "Nope" })).toBe(false);
    expect(await h.controller.setPauseMode(true)).toBe(false);
    expect(await h.controller.swapRoles("keep")).toBe(false);
    expect(
      await h.controller.saveCustomTheme({
        id: null,
        scope: "local",
        payload: {
          name: "Blocked Preview Theme",
          definition: resolveBuiltInThemeDefinition({ preset: "warm", mode: "light" }),
        },
      }),
    ).toBe(false);

    h.setOnline(false);
    expect(await h.controller.completeQuest(quest, "Offline done")).toBe(false);
    expect(h.controller.getState().pendingQueueCount).toBe(0);
    h.setOnline(true);

    expect(h.backend.activity.length).toBe(activityCountBefore);
    const sessionAfter = h.controller.getState().session;
    if (sessionAfter?.kind === "ready") {
      expect(sessionAfter.household.version).toBe(versionBefore);
      expect(sessionAfter.household.balance).toBe(balanceBefore);
    }

    expect(h.controller.setPreviewAsEarner(false)).toBe(true);
    expect(h.controller.getState().previewAsEarner).toBe(false);
    expect(h.controller.getState().previewNotice).toBeNull();

    expect(h.controller.setPreviewAsEarner(true)).toBe(true);
    await h.controller.switchDevMember("member_b");
    expect(h.controller.getState().previewAsEarner).toBe(false);
    expect(await h.controller.pairWithKeyInput(recoveryKey)).toBe(true);
    expect(h.controller.setPreviewAsEarner(true)).toBe(false);
    expect(h.controller.getState().previewAsEarner).toBe(false);

    h.controller.dispose();
  });

  it("blocks Jar governance writes during Multi-Jar preview and auto-exits preview when switching Jars", async () => {
    const h = createMultiJarHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");

    const created = await h.controller.createNewJar({
      earnerMemberId: "member_charlie",
      profile: { ...DEFAULT_HOUSEHOLD_PROFILE, memberBName: "Charlie" },
    });
    const charlieJarId = created?.jarId ?? "";
    expect(charlieJarId.length).toBeGreaterThan(0);

    expect(h.controller.setPreviewAsEarner(true)).toBe(true);
    expect(h.controller.getState().previewAsEarner).toBe(true);

    expect(
      await h.controller.createNewJar({
        earnerMemberId: "member_b",
        profile: DEFAULT_HOUSEHOLD_PROFILE,
      }),
    ).toBeNull();
    expect(await h.controller.setJarArchived(charlieJarId, true)).toBe(false);
    expect(await h.controller.deleteJar(charlieJarId)).toBe(false);
    expect(await h.controller.addCoOrganizer(charlieJarId, { memberId: "member_partner" })).toBe(
      false,
    );
    expect(await h.controller.inviteInstanceMember({ email: "guest@home.test" })).toBe(false);
    expect(h.controller.getState().previewNotice).toBe(
      "Preview mode is read-only. Exit preview to make changes.",
    );

    await h.controller.selectJar(PRIMARY_JAR_ID);
    expect(h.controller.getState().activeJarId).toBe(PRIMARY_JAR_ID);
    expect(h.controller.getState().previewAsEarner).toBe(false);
    expect(h.controller.getState().previewNotice).toBeNull();

    h.controller.dispose();
  });

  it("does not fall back to stale offline cache on HTTP 403 errors and toggles reactions cleanly", async () => {
    const h = createTestHarness();
    await h.controller.start();
    await h.controller.initializeHousehold("member_a");
    await h.controller.adjustPoints({ kind: "bonus", amount: 15, note: "Cached entry" });

    // Verify offline cache was populated
    expect(h.offlineSnapshots.size).toBeGreaterThan(0);

    // Simulate HTTP 403 (revoked / unauthorized) on reload — must NOT silently restore stale cache
    h.backend.syncWorkspaceDelay = () =>
      Promise.reject(new ApiHttpError("Forbidden", 403, "UNAUTHORIZED_ROLE"));
    await h.controller.start();
    const stateAfter403 = h.controller.getState();
    expect(stateAfter403.isOffline).toBe(false);
    expect(stateAfter403.errorMessage).toContain("Forbidden");

    // Reload normally and verify reactions toggle cleanly
    await h.controller.start();
    const entry = h.controller.getState().activityItems[0]?.entry;
    expect(entry).toBeDefined();
    if (entry !== undefined) {
      await h.controller.reactToActivity(entry.id, "❤️");
      const afterReact = h.controller.getState().activityItems[0]?.entry;
      expect(afterReact?.reactions.some((r) => r.reaction === "❤️")).toBe(true);
    }

    h.controller.dispose();
  });
});
