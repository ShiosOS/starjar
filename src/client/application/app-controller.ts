import {
  validateOptionalNote,
  validatePositivePointAmount,
  type ActivityReaction,
  type PointAdjustmentKind,
} from "../../shared/domain/activity/activity-entry";
import {
  computeWeeklyRecap,
  type WeeklyRecapSummary,
} from "../../shared/domain/activity/weekly-recap";
import {
  DEFAULT_PRIVACY_LOCK_CONFIG,
  MAX_LOCAL_CUSTOM_THEMES,
  resolveActiveTheme,
  resolveBuiltInThemeDefinition,
  themePreferenceFromSelection,
  validateCustomThemePayload,
  type ActiveThemeSelection,
  type CustomThemeScope,
  type PrivacyLockConfig,
  type SavedCustomTheme,
  type ThemeDefinition,
  type ThemePreference,
} from "../../shared/domain/device/device-preferences";
import {
  DEFAULT_HOUSEHOLD_PROFILE,
  validateHouseholdProfile,
  validateQuickNotePresets,
  type HouseholdProfile,
  type HouseholdSnapshot,
  type QuickNotePreset,
  type RoleSwapBalanceMode,
} from "../../shared/domain/household/household";
import type { AuthenticatedMember, MemberSlot } from "../../shared/domain/household/member-slot";
import {
  actorSlotForJarRole,
  isJarOrganizerRole,
  PRIMARY_JAR_ID,
  type InstanceMember,
  type JarSummary,
} from "../../shared/domain/jars/jar";
import { validateMakeupPayload, validatePointsRestored } from "../../shared/domain/makeups/makeup";
import {
  SUBSCRIBABLE_NOTIFICATION_EVENTS,
  validateDiscreetConfig,
  validateQuietHours,
  type DiscreetModeConfig,
  type NotificationEventType,
  type QuietHoursConfig,
} from "../../shared/domain/notifications/notification-event";
import {
  encodeRecoveryKey,
  formatQrPayload,
  parseQrPayload,
} from "../../shared/domain/privacy/recovery-key";
import { validateQuestPayload } from "../../shared/domain/quests/quest";
import { validateRecurrenceSchedule } from "../../shared/domain/quests/recurrence";
import { validateRewardPayload } from "../../shared/domain/rewards/reward";
import { validateHouseRulePayload } from "../../shared/domain/rules/house-rule";
import { DomainError } from "../../shared/domain/shared/errors";
import {
  ApiHttpError,
  isNetworkError,
  type CacheMaintenancePort,
  type CipherPort,
  type ClientApiPort,
  type CreateNewJarInput,
  type DecryptedActivityItem,
  type DecryptedHouseRuleItem,
  type DecryptedJarSummaryItem,
  type DecryptedMakeupItem,
  type DecryptedQuestItem,
  type DecryptedRedemptionItem,
  type DecryptedRewardItem,
  type DiscreetPreferencesPort,
  type HouseRuleDraftInput,
  type KeyStorePort,
  type LiveSyncEvent,
  type LiveSyncPort,
  type MakeupDraftInput,
  type OfflineCachePort,
  type OfflineMutationPayload,
  type OfflineQueuePort,
  type OnlineStatusPort,
  type PlatformInfoPort,
  type PushConfigDto,
  type PushDispatchResult,
  type QrCodeGeneratorPort,
  type QuestDraftInput,
  type QueuedOfflineMutation,
  type RewardDraftInput,
  type RuleSlipInput,
  type SaveCustomThemeInput,
  type SyncConflictItem,
  type SyncStateDto,
  type ThemePreferencesPort,
  type UndoableAdjustment,
} from "./ports";
import {
  applyOptimisticMutation,
  applyPendingMutations,
  formatMutationSummary,
  type OptimisticWorkspaceState,
} from "./optimistic-mutations";
import type { PrivacyLockService } from "./privacy-lock-service";
import { createPushDispatcher } from "./push-dispatcher";
import {
  activityMetaAad,
  createWorkspaceCodec,
  makeupNoteAad,
  makeupPayloadAad,
  profileAad,
  questNoteAad,
  questPayloadAad,
  redemptionAad,
  rewardPayloadAad,
  rulePayloadAad,
  themePayloadAad,
} from "./workspace-codec";

const DEFAULT_ACTIVITY_LIMIT = 30;
const DEFAULT_QUIET_HOURS: QuietHoursConfig = {
  quietStartMinutes: null,
  quietEndMinutes: null,
  timezone: null,
};

type SessionView =
  | { readonly kind: "uninitialized" }
  | { readonly kind: "no_jars" }
  | { readonly kind: "needs_pairing"; readonly household: HouseholdSnapshot }
  | {
      readonly kind: "ready";
      readonly household: HouseholdSnapshot;
      readonly profile: HouseholdProfile;
    };

export interface AppStateSnapshot {
  readonly member: AuthenticatedMember | null;
  readonly session: SessionView | null;
  readonly jars: readonly DecryptedJarSummaryItem[];
  readonly activeJarId: string;
  readonly activeJarSummary: DecryptedJarSummaryItem | null;
  readonly instanceMembers: readonly InstanceMember[];
  readonly loadingMembers: boolean;
  readonly activityItems: readonly DecryptedActivityItem[];
  readonly activityHasMore: boolean;
  readonly loadingActivity: boolean;
  readonly questItems: readonly DecryptedQuestItem[];
  readonly loadingQuests: boolean;
  readonly ruleItems: readonly DecryptedHouseRuleItem[];
  readonly loadingRules: boolean;
  readonly makeupItems: readonly DecryptedMakeupItem[];
  readonly loadingMakeups: boolean;
  readonly rewardItems: readonly DecryptedRewardItem[];
  readonly redemptionItems: readonly DecryptedRedemptionItem[];
  readonly loadingShop: boolean;
  readonly liveConnected: boolean;
  readonly isOffline: boolean;
  readonly cachedAt: number | null;
  readonly pendingQueueCount: number;
  readonly syncConflicts: readonly SyncConflictItem[];
  readonly replayingQueue: boolean;
  readonly appVersion: string;
  readonly theme: ThemePreference;
  readonly activeThemeSelection: ActiveThemeSelection;
  readonly resolvedTheme: ThemeDefinition;
  readonly localCustomThemes: readonly SavedCustomTheme[];
  readonly sharedCustomThemes: readonly SavedCustomTheme[];
  readonly privacyLockConfig: PrivacyLockConfig;
  readonly privacyLockBusy: boolean;
  readonly isLocked: boolean;
  readonly verifyingPin: boolean;
  readonly lockError: string | null;
  readonly loading: boolean;
  readonly busy: boolean;
  readonly errorMessage: string | null;
  readonly savedNotice: string | null;
  readonly undoableAdjustment: UndoableAdjustment | null;
  readonly weeklyRecap: WeeklyRecapSummary;
  readonly justInitialized: boolean;
  readonly showIosInstallGuide: boolean;
  readonly previewAsEarner: boolean;
  readonly previewNotice: string | null;
}

export interface AppController {
  getState(): AppStateSnapshot;
  subscribe(listener: (state: AppStateSnapshot) => void): () => void;
  start(initialJarId?: string): Promise<void>;
  dispose(): void;
  clearError(): void;
  setPreviewAsEarner(enabled: boolean): boolean;
  dismissPreviewNotice(): void;
  retrySyncConflict(id: string): Promise<void>;
  dismissSyncConflict(id: string): Promise<void>;
  clearCacheAndReload(): Promise<void>;
  getRecoveryKey(): string | null;
  generatePairingQr(): Promise<string | null>;
  exportHouseholdJson(): string | null;
  switchDevMember(slot: MemberSlot): Promise<void>;
  selectJar(jarId: string): Promise<void>;
  createNewJar(
    input: CreateNewJarInput,
  ): Promise<{ readonly jarId: string; readonly backupCode: string } | null>;
  setJarArchived(jarId: string, archived: boolean): Promise<boolean>;
  deleteJar(jarId: string): Promise<boolean>;
  addCoOrganizer(
    jarId: string,
    input: { readonly memberId?: string; readonly email?: string },
  ): Promise<boolean>;
  removeCoOrganizer(jarId: string, memberId: string): Promise<boolean>;
  loadInstanceMembers(): Promise<void>;
  inviteInstanceMember(input: {
    readonly email: string;
    readonly canCreateJars?: boolean;
  }): Promise<boolean>;
  setMemberCanCreateJars(memberId: string, canCreateJars: boolean): Promise<boolean>;
  revokeInstanceMember(memberId: string): Promise<boolean>;
  initializeHousehold(assignerSlot: MemberSlot, profile?: HouseholdProfile): Promise<boolean>;
  pairWithKeyInput(rawInput: string): Promise<boolean>;
  updateProfile(profile: HouseholdProfile): Promise<boolean>;
  setPauseMode(paused: boolean): Promise<boolean>;
  pinGoalReward(rewardId: string | null): Promise<boolean>;
  saveQuickNotes(presets: readonly QuickNotePreset[]): Promise<boolean>;
  adjustPoints(input: {
    readonly kind: PointAdjustmentKind;
    readonly amount: number;
    readonly note: string;
  }): Promise<boolean>;
  undoLastAdjustment(): Promise<boolean>;
  reverseAdjustment(item: DecryptedActivityItem): Promise<boolean>;
  dismissUndoToast(): void;
  reactToActivity(entryId: string, reaction: ActivityReaction): Promise<boolean>;
  swapRoles(balanceMode: RoleSwapBalanceMode): Promise<boolean>;
  refreshActivity(): Promise<void>;
  loadMoreActivity(): Promise<void>;
  saveQuest(questId: string | null, draft: QuestDraftInput): Promise<boolean>;
  archiveQuest(questId: string): Promise<boolean>;
  completeQuest(item: DecryptedQuestItem, note: string): Promise<boolean>;
  approveQuest(item: DecryptedQuestItem, approvalNote?: string): Promise<boolean>;
  rejectQuest(item: DecryptedQuestItem, note: string): Promise<boolean>;
  saveHouseRule(ruleId: string | null, draft: HouseRuleDraftInput): Promise<boolean>;
  deleteHouseRule(ruleId: string): Promise<boolean>;
  recordRuleBonus(item: DecryptedHouseRuleItem): Promise<boolean>;
  recordRuleSlip(item: DecryptedHouseRuleItem, input: RuleSlipInput): Promise<boolean>;
  createMakeup(draft: MakeupDraftInput): Promise<boolean>;
  submitMakeupDone(item: DecryptedMakeupItem, note?: string): Promise<boolean>;
  signOffMakeup(item: DecryptedMakeupItem): Promise<boolean>;
  sendBackMakeup(item: DecryptedMakeupItem, feedbackNote: string): Promise<boolean>;
  saveReward(rewardId: string | null, draft: RewardDraftInput): Promise<boolean>;
  redeemReward(item: DecryptedRewardItem): Promise<boolean>;
  fulfillRedemption(item: DecryptedRedemptionItem, note: string): Promise<boolean>;
  refundRedemption(item: DecryptedRedemptionItem, note: string): Promise<boolean>;
  detectTimezone(): string;
  getPushConfig(): Promise<PushConfigDto>;
  loadDiscreetConfig(): Promise<DiscreetModeConfig>;
  saveDiscreetConfig(config: DiscreetModeConfig): Promise<DiscreetModeConfig>;
  getActivePushPreferences(endpoint: string | null): Promise<{
    readonly enabledEvents: readonly NotificationEventType[];
    readonly mutedJarIds: readonly string[];
    readonly quietHours: QuietHoursConfig;
  }>;
  savePushSubscription(input: {
    readonly endpoint: string;
    readonly p256dh: string;
    readonly auth: string;
    readonly enabledEvents: readonly NotificationEventType[];
    readonly mutedJarIds?: readonly string[];
    readonly quietHours?: QuietHoursConfig;
  }): Promise<void>;
  toggleJarPushMute(jarId: string, endpoint?: string): Promise<readonly string[]>;
  removePushSubscription(endpoint: string): Promise<void>;
  sendTestPush(): Promise<PushDispatchResult>;
  selectBuiltInTheme(preference: ThemePreference): void;
  selectCustomTheme(scope: CustomThemeScope, themeId: string): void;
  saveCustomTheme(input: SaveCustomThemeInput): Promise<boolean>;
  deleteCustomTheme(scope: CustomThemeScope, themeId: string): Promise<boolean>;
  enablePin(pin: string, blurOnBackground: boolean): Promise<void>;
  disablePin(): Promise<void>;
  setBlurOnBackground(enabled: boolean): Promise<void>;
  lockNow(): void;
  lockOnBackground(): void;
  verifyPin(pin: string): Promise<void>;
  dismissBlur(): void;
}

export interface AppControllerDeps {
  readonly api: ClientApiPort;
  readonly cipher: CipherPort;
  readonly keyStore: KeyStorePort;
  readonly liveSync: LiveSyncPort;
  readonly offlineCache: OfflineCachePort;
  readonly offlineQueue: OfflineQueuePort;
  readonly cacheMaintenance: CacheMaintenancePort;
  readonly onlineStatus: OnlineStatusPort;
  readonly themeStore: ThemePreferencesPort;
  readonly privacyLockService: PrivacyLockService;
  readonly discreetStore: DiscreetPreferencesPort;
  readonly qrGenerator: QrCodeGeneratorPort;
  readonly platform: PlatformInfoPort;
  readonly createId: () => string;
  readonly now?: () => number;
}

const EMPTY_COLLECTIONS: Pick<
  AppStateSnapshot,
  | "activityItems"
  | "activityHasMore"
  | "questItems"
  | "ruleItems"
  | "makeupItems"
  | "rewardItems"
  | "redemptionItems"
  | "sharedCustomThemes"
> = {
  activityItems: [],
  activityHasMore: false,
  questItems: [],
  ruleItems: [],
  makeupItems: [],
  rewardItems: [],
  redemptionItems: [],
  sharedCustomThemes: [],
};

const EMPTY_WEEKLY_RECAP: WeeklyRecapSummary = {
  windowDays: 7,
  starsEarned: 0,
  tasksCompleted: 0,
  activeStreaks: 0,
  longestStreak: 0,
  rewardsEnjoyed: 0,
  hasActivity: false,
};

function jarKeyScopeFor(member: AuthenticatedMember, jarId: string): string {
  if (member.devMode) {
    const id = member.memberId ?? member.slot;
    return `dev:${id}:jar:${jarId}`;
  }
  return `jar:${jarId}`;
}

function legacyPrimaryKeyScopeFor(member: AuthenticatedMember): string {
  return member.devMode ? `dev:${member.slot}` : "household-key";
}

function jarDataScopeFor(member: AuthenticatedMember, jarId: string): string {
  const id = member.memberId ?? member.slot;
  return member.devMode ? `dev:${id}:jar:${jarId}` : `member:${id}:jar:${jarId}`;
}

function fallbackTitleForJar(
  summary: JarSummary,
  membersDirectory: readonly InstanceMember[],
): string {
  const earner = membersDirectory.find((item) => item.id === summary.jar.earnerMemberId);
  if (earner !== undefined) {
    const localPart = earner.email.split("@")[0]?.trim() ?? "";
    if (localPart.length > 0) {
      const label = localPart.charAt(0).toUpperCase() + localPart.slice(1);
      return `${label}'s Jar`;
    }
  }
  return summary.jar.id === PRIMARY_JAR_ID ? "Household Jar" : "Shared Jar";
}

function countPendingApprovals(
  quests: readonly DecryptedQuestItem[],
  makeups: readonly DecryptedMakeupItem[],
  redemptions: readonly DecryptedRedemptionItem[],
): number {
  const pendingQuests = quests.filter((item) => item.quest.status === "pending_approval").length;
  const pendingMakeups = makeups.filter((item) => item.makeup.status === "pending_signoff").length;
  const pendingRedemptions = redemptions.filter(
    (item) => item.redemption.status === "pending",
  ).length;
  return pendingQuests + pendingMakeups + pendingRedemptions;
}

function withSyncedJarSummary(
  summary: DecryptedJarSummaryItem,
  household: HouseholdSnapshot,
  profile: HouseholdProfile,
  pendingApprovalsCount: number,
): DecryptedJarSummaryItem {
  return {
    ...summary,
    jar: {
      ...summary.jar,
      balance: household.balance,
      pausedAt: household.pausedAt,
      pinnedRewardId: household.pinnedRewardId,
      version: household.version,
      updatedAt: household.updatedAt,
      encryptedProfile: household.encryptedProfile,
    },
    profile,
    needsPairing: false,
    pendingApprovalsCount,
  };
}

function replaceJarSummary(
  jars: readonly DecryptedJarSummaryItem[],
  updated: DecryptedJarSummaryItem,
): readonly DecryptedJarSummaryItem[] {
  return jars.map((item) => (item.jar.id === updated.jar.id ? updated : item));
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function createAppController(deps: AppControllerDeps): AppController {
  const nowFn = deps.now ?? (() => Date.now());
  const codec = createWorkspaceCodec(deps.cipher);
  const push = createPushDispatcher({
    api: deps.api,
    cipher: deps.cipher,
    createId: deps.createId,
  });
  const listeners = new Set<(state: AppStateSnapshot) => void>();

  let currentRawKey: Uint8Array | null = null;
  let requestEpoch = 0;
  let disconnectLiveSync: (() => void) | null = null;
  let unsubscribeOnline: (() => void) | null = null;
  let offlineMutations: readonly QueuedOfflineMutation[] = [];
  let isReplaying = false;
  let inFlightReversalTargetId: string | null = null;
  let activePushEndpoint: string | null = null;
  let activeLoadCount = 0;
  let activeCollectionSyncCount = 0;
  let activeActivityLoadCount = 0;
  let activeBusyCount = 0;

  const initialLocalThemes = deps.themeStore.loadLocalThemes();
  const initialStoredSelection = deps.themeStore.loadSelection();
  const initialFallbackPref = deps.themeStore.load();
  const initialResolved =
    initialStoredSelection.kind === "custom" && initialStoredSelection.scope === "household"
      ? {
          selection: initialStoredSelection,
          definition: resolveBuiltInThemeDefinition(initialFallbackPref),
          fellBack: false,
        }
      : resolveActiveTheme({
          selection: initialStoredSelection,
          localThemes: initialLocalThemes,
          sharedThemes: [],
          fallbackMode: initialFallbackPref.mode,
        });

  let state: AppStateSnapshot = {
    member: null,
    session: null,
    jars: [],
    activeJarId: PRIMARY_JAR_ID,
    activeJarSummary: null,
    instanceMembers: [],
    loadingMembers: false,
    ...EMPTY_COLLECTIONS,
    loadingActivity: false,
    loadingQuests: false,
    loadingRules: false,
    loadingMakeups: false,
    loadingShop: false,
    liveConnected: false,
    isOffline: !deps.onlineStatus.isOnline(),
    cachedAt: null,
    pendingQueueCount: 0,
    syncConflicts: [],
    replayingQueue: false,
    appVersion: deps.platform.getAppVersion(),
    theme: themePreferenceFromSelection(initialResolved.selection, initialResolved.definition),
    activeThemeSelection: initialResolved.selection,
    resolvedTheme: initialResolved.definition,
    localCustomThemes: initialLocalThemes,
    privacyLockConfig: DEFAULT_PRIVACY_LOCK_CONFIG,
    privacyLockBusy: false,
    isLocked: false,
    verifyingPin: false,
    lockError: null,
    loading: true,
    busy: false,
    errorMessage: null,
    savedNotice: null,
    undoableAdjustment: null,
    weeklyRecap: EMPTY_WEEKLY_RECAP,
    justInitialized: false,
    showIosInstallGuide: deps.platform.isIosNonStandalone(),
    previewAsEarner: false,
    previewNotice: null,
  };

  function canPreviewAsEarnerFor(snapshot: AppStateSnapshot): boolean {
    if (snapshot.session?.kind !== "ready") {
      return false;
    }
    if (snapshot.activeJarSummary !== null) {
      return isJarOrganizerRole(snapshot.activeJarSummary.role);
    }
    return (
      snapshot.member !== null && snapshot.member.slot === snapshot.session.household.assignerSlot
    );
  }

  function setState(patch: Partial<AppStateSnapshot>): void {
    let next: AppStateSnapshot = { ...state, ...patch };
    if (patch.activityItems !== undefined || patch.questItems !== undefined) {
      next = {
        ...next,
        weeklyRecap: computeWeeklyRecap({
          entries: next.activityItems.map((item) => item.entry),
          quests: next.questItems.map((item) => item.quest),
          nowMs: nowFn(),
        }),
      };
    }

    if (
      patch.jars === undefined &&
      patch.activeJarSummary === undefined &&
      next.session?.kind === "ready" &&
      next.activeJarSummary !== null &&
      (patch.session !== undefined ||
        patch.questItems !== undefined ||
        patch.makeupItems !== undefined ||
        patch.redemptionItems !== undefined)
    ) {
      const readySession = next.session;
      const pendingApprovalsCount = countPendingApprovals(
        next.questItems,
        next.makeupItems,
        next.redemptionItems,
      );
      const updatedSummary = withSyncedJarSummary(
        next.activeJarSummary,
        readySession.household,
        readySession.profile,
        pendingApprovalsCount,
      );
      next = {
        ...next,
        activeJarSummary: updatedSummary,
        jars: replaceJarSummary(next.jars, updatedSummary),
      };
    }

    if (
      next.previewAsEarner &&
      (next.activeJarId !== state.activeJarId || !canPreviewAsEarnerFor(next))
    ) {
      next = {
        ...next,
        previewAsEarner: false,
        previewNotice: null,
      };
    }

    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function beginLoad(patch: Partial<AppStateSnapshot> = {}): void {
    activeLoadCount += 1;
    setState({ ...patch, loading: true });
  }

  function endLoad(): void {
    activeLoadCount = Math.max(0, activeLoadCount - 1);
    setState({ loading: activeLoadCount > 0 });
  }

  function beginCollectionSync(): void {
    activeCollectionSyncCount += 1;
    setState({
      loadingQuests: true,
      loadingRules: true,
      loadingMakeups: true,
      loadingShop: true,
      loadingActivity: true,
    });
  }

  function endCollectionSync(): void {
    activeCollectionSyncCount = Math.max(0, activeCollectionSyncCount - 1);
    const syncing = activeCollectionSyncCount > 0;
    setState({
      loadingQuests: syncing,
      loadingRules: syncing,
      loadingMakeups: syncing,
      loadingShop: syncing,
      loadingActivity: syncing || activeActivityLoadCount > 0,
    });
  }

  function beginActivityLoad(): void {
    activeActivityLoadCount += 1;
    setState({ loadingActivity: true });
  }

  function endActivityLoad(): void {
    activeActivityLoadCount = Math.max(0, activeActivityLoadCount - 1);
    setState({ loadingActivity: activeCollectionSyncCount > 0 || activeActivityLoadCount > 0 });
  }

  function beginBusy(patch: Partial<AppStateSnapshot> = {}): void {
    activeBusyCount += 1;
    setState({ ...patch, busy: true });
  }

  function endBusy(): void {
    activeBusyCount = Math.max(0, activeBusyCount - 1);
    setState({ busy: activeBusyCount > 0 });
  }

  async function loadJarKey(
    member: AuthenticatedMember,
    jarId: string,
  ): Promise<Uint8Array | null> {
    const scoped = await deps.keyStore.loadKey(jarKeyScopeFor(member, jarId));
    if (scoped !== null) {
      return scoped;
    }
    if (jarId === PRIMARY_JAR_ID) {
      return deps.keyStore.loadKey(legacyPrimaryKeyScopeFor(member));
    }
    return null;
  }

  async function clearJarKey(member: AuthenticatedMember, jarId: string): Promise<void> {
    await deps.keyStore.clearKey(jarKeyScopeFor(member, jarId));
    if (jarId === PRIMARY_JAR_ID) {
      await deps.keyStore.clearKey(legacyPrimaryKeyScopeFor(member));
    }
  }

  const PREVIEW_ONLY_NOTICE = "Preview mode is read-only. Exit preview to make changes.";

  function guardNotPreviewing(): boolean {
    if (state.previewAsEarner) {
      setState({ previewNotice: PREVIEW_ONLY_NOTICE });
      return false;
    }
    return true;
  }

  function isActiveJarArchived(): boolean {
    return state.activeJarSummary?.jar.status === "archived";
  }

  function guardNotArchived(): boolean {
    if (!guardNotPreviewing()) {
      return false;
    }
    if (isActiveJarArchived()) {
      setState({ errorMessage: "This Jar is archived and read-only." });
      return false;
    }
    return true;
  }

  function effectiveActorSlot(): MemberSlot {
    if (state.activeJarSummary !== null) {
      return actorSlotForJarRole(state.activeJarSummary.jar, state.activeJarSummary.role);
    }
    return state.member?.slot ?? "member_a";
  }

  function currentMemberIsAssigner(assignerSlot: MemberSlot): boolean {
    if (state.activeJarSummary !== null) {
      return isJarOrganizerRole(state.activeJarSummary.role);
    }
    return state.member !== null && state.member.slot === assignerSlot;
  }

  function applyReconciledTheme(
    selection: ActiveThemeSelection,
    localThemes: readonly SavedCustomTheme[],
    sharedThemes: readonly SavedCustomTheme[],
  ): Pick<AppStateSnapshot, "activeThemeSelection" | "resolvedTheme" | "theme"> {
    const resolved = resolveActiveTheme({
      selection,
      localThemes,
      sharedThemes,
      fallbackMode: state.resolvedTheme.mode,
    });
    if (resolved.fellBack) {
      deps.themeStore.saveSelection(resolved.selection);
    }
    deps.themeStore.applyDefinition(resolved.definition);
    return {
      activeThemeSelection: resolved.selection,
      resolvedTheme: resolved.definition,
      theme: themePreferenceFromSelection(resolved.selection, resolved.definition),
    };
  }

  function applyBuiltInTheme(preference: ThemePreference): void {
    const selection: ActiveThemeSelection = {
      kind: "builtin",
      preset: preference.preset,
      mode: preference.mode,
    };
    const definition = resolveBuiltInThemeDefinition(preference);
    deps.themeStore.saveSelection(selection);
    deps.themeStore.applyDefinition(definition);
    setState({
      activeThemeSelection: selection,
      resolvedTheme: definition,
      theme: preference,
    });
  }

  function setQueueState(items: readonly QueuedOfflineMutation[]): void {
    offlineMutations = items;
    const pendingQueueCount = items.filter((item) => item.status === "pending").length;
    const syncConflicts: SyncConflictItem[] = items
      .filter((item) => item.status === "failed")
      .map((item) => ({
        id: item.id,
        summary: item.summary,
        errorMessage: item.errorMessage ?? "Could not sync this change.",
        createdAt: item.createdAt,
      }));
    setState({ pendingQueueCount, syncConflicts });
  }

  async function persistQueue(
    scope: string,
    rawKey: Uint8Array,
    items: readonly QueuedOfflineMutation[],
    expectedJarId?: string,
  ): Promise<void> {
    if (expectedJarId === undefined || expectedJarId === state.activeJarId) {
      setQueueState(items);
    }
    await deps.offlineQueue.save(scope, rawKey, items);
  }

  async function dispatchQueuedPayload(
    jarId: string,
    payload: OfflineMutationPayload,
  ): Promise<void> {
    switch (payload.kind) {
      case "adjust_points":
        await deps.api.adjustPoints(
          {
            kind: payload.adjustmentKind,
            amount: payload.amount,
            entryId: payload.entryId,
            encryptedMeta: payload.encryptedMeta,
            idempotencyKey: payload.idempotencyKey,
          },
          jarId,
        );
        return;
      case "complete_quest":
        await deps.api.completeQuest(
          payload.questId,
          {
            entryId: payload.entryId,
            submissionId: payload.submissionId,
            encryptedNote: payload.encryptedNote,
            encryptedActivityMeta: payload.encryptedActivityMeta,
            idempotencyKey: payload.idempotencyKey,
          },
          jarId,
        );
        return;
      case "approve_quest":
        await deps.api.approveQuest(
          payload.questId,
          {
            entryId: payload.entryId,
            encryptedApprovalNote: payload.encryptedApprovalNote,
            encryptedActivityMeta: payload.encryptedActivityMeta,
            idempotencyKey: payload.idempotencyKey,
          },
          jarId,
        );
        return;
      case "redeem_reward":
        await deps.api.redeemReward(
          payload.rewardId,
          {
            redemptionId: payload.redemptionId,
            entryId: payload.entryId,
            encryptedSnapshot: payload.encryptedSnapshot,
            encryptedActivityMeta: payload.encryptedActivityMeta,
            idempotencyKey: payload.idempotencyKey,
          },
          jarId,
        );
        return;
    }
  }

  async function replayOfflineQueue(
    member: AuthenticatedMember,
    jarId: string,
    rawKey: Uint8Array,
    epoch: number,
  ): Promise<boolean> {
    if (isReplaying) {
      return false;
    }
    const scope = jarDataScopeFor(member, jarId);
    const loaded = await deps.offlineQueue.load(scope, rawKey);
    if (epoch !== requestEpoch) {
      return false;
    }
    setQueueState(loaded);
    if (!loaded.some((item) => item.status === "pending")) {
      return false;
    }
    if (!deps.onlineStatus.isOnline()) {
      return true;
    }

    isReplaying = true;
    setState({ replayingQueue: true });
    let wentOffline = false;
    try {
      let working: readonly QueuedOfflineMutation[] = loaded;
      for (const item of loaded) {
        if (epoch !== requestEpoch) {
          break;
        }
        if (item.status !== "pending") {
          continue;
        }
        try {
          await dispatchQueuedPayload(jarId, item.payload);
          working = working.filter((entry) => entry.id !== item.id);
          await persistQueue(scope, rawKey, working, jarId);
        } catch (error) {
          if (isNetworkError(error)) {
            wentOffline = true;
            break;
          }
          const failureMessage = errorText(error, "Could not sync this change.");
          working = working.map((entry) =>
            entry.id === item.id
              ? { ...entry, status: "failed", errorMessage: failureMessage }
              : entry,
          );
          await persistQueue(scope, rawKey, working, jarId);
        }
      }
      return wentOffline;
    } finally {
      isReplaying = false;
      setState({ replayingQueue: false });
    }
  }

  interface OptimisticRollbackSnapshot {
    readonly session: SessionView;
    readonly questItems: readonly DecryptedQuestItem[];
    readonly rewardItems: readonly DecryptedRewardItem[];
    readonly redemptionItems: readonly DecryptedRedemptionItem[];
    readonly activityItems: readonly DecryptedActivityItem[];
  }

  async function executeOptimisticMutation<TResponse>(options: {
    readonly payload: OfflineMutationPayload;
    readonly summary: string;
    readonly fallbackError: string;
    readonly sendOnline: () => Promise<TResponse>;
    readonly onOnlineSuccess: (
      response: TResponse,
      rollback: OptimisticRollbackSnapshot,
      rawKey: Uint8Array,
      profile: HouseholdProfile,
      epoch: number,
    ) => Promise<void>;
  }): Promise<boolean> {
    if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
      return false;
    }
    if (!guardNotArchived()) {
      return false;
    }
    const member = state.member;
    const jarId = state.activeJarId;
    const rawKey = currentRawKey;
    const scope = jarDataScopeFor(member, jarId);
    const profile = state.session.profile;
    const now = nowFn();
    const baseWorkspace: OptimisticWorkspaceState = {
      household: state.session.household,
      questItems: state.questItems,
      rewardItems: state.rewardItems,
      redemptionItems: state.redemptionItems,
      activityItems: state.activityItems,
    };
    const optimistic = applyOptimisticMutation(baseWorkspace, options.payload, now);
    const queuedItem: QueuedOfflineMutation = {
      id: deps.createId(),
      createdAt: now,
      summary: options.summary,
      payload: options.payload,
      status: "pending",
      errorMessage: null,
    };

    if (state.isOffline || !deps.onlineStatus.isOnline()) {
      setState({
        errorMessage: null,
        isOffline: true,
        session: { kind: "ready", household: optimistic.household, profile },
        questItems: optimistic.questItems,
        rewardItems: optimistic.rewardItems,
        redemptionItems: optimistic.redemptionItems,
        activityItems: optimistic.activityItems,
      });
      await persistQueue(scope, rawKey, [...offlineMutations, queuedItem], jarId);
      await persistOfflineCache(jarId);
      return true;
    }

    const epoch = nextEpoch();
    const rollback: OptimisticRollbackSnapshot = {
      session: state.session,
      questItems: state.questItems,
      rewardItems: state.rewardItems,
      redemptionItems: state.redemptionItems,
      activityItems: state.activityItems,
    };
    beginBusy({
      errorMessage: null,
      session: { kind: "ready", household: optimistic.household, profile },
      questItems: optimistic.questItems,
      rewardItems: optimistic.rewardItems,
      redemptionItems: optimistic.redemptionItems,
      activityItems: optimistic.activityItems,
    });
    try {
      let response: TResponse;
      try {
        response = await options.sendOnline();
      } catch (error) {
        if (isNetworkError(error)) {
          if (epoch === requestEpoch && jarId === state.activeJarId) {
            await persistQueue(scope, rawKey, [...offlineMutations, queuedItem], jarId);
            setState({ isOffline: true, liveConnected: false });
            await persistOfflineCache(jarId);
          } else {
            const existingQueue = await deps.offlineQueue.load(scope, rawKey);
            await deps.offlineQueue.save(scope, rawKey, [...existingQueue, queuedItem]);
          }
          return true;
        }
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({
            ...rollback,
            errorMessage: errorText(error, options.fallbackError),
          });
        }
        return false;
      }

      if (epoch !== requestEpoch || jarId !== state.activeJarId) {
        return true;
      }
      await options.onOnlineSuccess(response, rollback, rawKey, profile, epoch);
      return true;
    } finally {
      endBusy();
    }
  }

  function nextEpoch(): number {
    requestEpoch += 1;
    return requestEpoch;
  }

  async function persistOfflineCache(expectedJarId?: string): Promise<void> {
    if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
      return;
    }
    if (expectedJarId !== undefined && expectedJarId !== state.activeJarId) {
      return;
    }
    const now = nowFn();
    const jarId = state.activeJarId;
    deps.offlineCache.saveLastMember(state.member);
    deps.offlineCache.saveActiveJarId(jarId);
    try {
      await deps.offlineCache.save(jarDataScopeFor(state.member, jarId), currentRawKey, {
        member: state.member,
        jarId,
        ...(state.activeJarSummary !== null ? { jarSummary: state.activeJarSummary } : {}),
        ...(state.jars.length > 0 ? { jars: state.jars } : {}),
        household: state.session.household,
        profile: state.session.profile,
        quests: state.questItems,
        rules: state.ruleItems,
        makeups: state.makeupItems,
        rewards: state.rewardItems,
        redemptions: state.redemptionItems,
        activity: state.activityItems,
        localCustomThemes: state.localCustomThemes,
        sharedCustomThemes: state.sharedCustomThemes,
        cachedAt: now,
      });
      if (jarId === state.activeJarId) {
        setState({ cachedAt: now });
      }
    } catch (_error) {
      if (jarId === state.activeJarId) {
        setState({ cachedAt: null });
      }
    }
  }

  async function tryRestoreOfflineCacheForJar(
    member: AuthenticatedMember,
    jarId: string,
    epoch: number,
  ): Promise<boolean> {
    const rawKey = await loadJarKey(member, jarId);
    if (epoch !== requestEpoch || rawKey === null) {
      return false;
    }
    const scope = jarDataScopeFor(member, jarId);
    const snapshot = await deps.offlineCache.load(scope, rawKey);
    if (epoch !== requestEpoch || snapshot === null) {
      return false;
    }
    const queued = await deps.offlineQueue.load(scope, rawKey);
    if (epoch !== requestEpoch) {
      return false;
    }
    currentRawKey = rawKey;
    setQueueState(queued);
    const localThemes =
      state.localCustomThemes.length > 0
        ? state.localCustomThemes
        : (snapshot.localCustomThemes ?? []);
    const sharedThemes = snapshot.sharedCustomThemes ?? [];
    const themePatch = applyReconciledTheme(state.activeThemeSelection, localThemes, sharedThemes);
    const nextJars = snapshot.jars ?? state.jars;
    const nextActiveSummary =
      snapshot.jarSummary ?? nextJars.find((item) => item.jar.id === jarId) ?? null;
    setState({
      member: snapshot.member,
      activeJarId: jarId,
      activeJarSummary: nextActiveSummary,
      jars: nextJars,
      session: {
        kind: "ready",
        household: snapshot.household,
        profile: snapshot.profile,
      },
      questItems: snapshot.quests,
      ruleItems: snapshot.rules ?? [],
      makeupItems: snapshot.makeups ?? [],
      rewardItems: snapshot.rewards,
      redemptionItems: snapshot.redemptions,
      activityItems: snapshot.activity,
      activityHasMore: false,
      localCustomThemes: localThemes,
      sharedCustomThemes: sharedThemes,
      ...themePatch,
      cachedAt: snapshot.cachedAt,
      isOffline: true,
      liveConnected: false,
    });
    return true;
  }

  async function tryRestoreOfflineCache(
    preferredJarId: string | undefined,
    epoch: number,
  ): Promise<boolean> {
    const lastMember = deps.offlineCache.loadLastMember();
    if (lastMember === null) {
      return false;
    }
    const candidates = [preferredJarId, deps.offlineCache.loadActiveJarId(), PRIMARY_JAR_ID];
    const tried = new Set<string>();
    for (const candidate of candidates) {
      if (epoch !== requestEpoch) {
        return false;
      }
      if (candidate === undefined || candidate === null || tried.has(candidate)) {
        continue;
      }
      tried.add(candidate);
      if (await tryRestoreOfflineCacheForJar(lastMember, candidate, epoch)) {
        return true;
      }
    }
    return false;
  }

  async function decryptJarSummaries(
    member: AuthenticatedMember,
    summaries: readonly JarSummary[],
    membersDirectory: readonly InstanceMember[],
  ): Promise<readonly DecryptedJarSummaryItem[]> {
    const items: DecryptedJarSummaryItem[] = [];
    for (const summary of summaries) {
      const fallbackTitle = fallbackTitleForJar(summary, membersDirectory);
      let decryptedProfile: HouseholdProfile | null = null;
      const rawKey = await loadJarKey(member, summary.jar.id);
      if (rawKey !== null) {
        const fingerprint = await deps.cipher.computeFingerprint(rawKey);
        if (fingerprint === summary.jar.keyFingerprint) {
          try {
            decryptedProfile = await codec.decryptProfile(
              rawKey,
              summary.jar.encryptedProfile,
              summary.jar.id,
            );
          } catch (_error) {
            decryptedProfile = null;
          }
        }
      }
      items.push({
        jar: summary.jar,
        role: summary.role,
        members: summary.members,
        pendingApprovalsCount: summary.pendingApprovalsCount,
        profile: decryptedProfile,
        needsPairing: decryptedProfile === null,
        fallbackTitle,
      });
    }
    return items;
  }

  async function fetchInstanceMembersBestEffort(
    member: AuthenticatedMember,
  ): Promise<readonly InstanceMember[]> {
    if (member.isAdmin !== true && member.canCreateJars !== true) {
      return [];
    }
    try {
      const dto = await deps.api.listMembers();
      return dto.members;
    } catch (_error) {
      return state.instanceMembers;
    }
  }

  async function decryptSyncCollections(
    rawKey: Uint8Array,
    syncDto: Extract<SyncStateDto, { readonly initialized: true }>,
    includeInactiveRewards: boolean,
    jarId: string,
  ): Promise<{
    readonly questItems: readonly DecryptedQuestItem[];
    readonly ruleItems: readonly DecryptedHouseRuleItem[];
    readonly makeupItems: readonly DecryptedMakeupItem[];
    readonly rewardItems: readonly DecryptedRewardItem[];
    readonly redemptionItems: readonly DecryptedRedemptionItem[];
    readonly activityItems: readonly DecryptedActivityItem[];
    readonly sharedCustomThemes: readonly SavedCustomTheme[];
    readonly activityHasMore: boolean;
  }> {
    const visibleRewards = includeInactiveRewards
      ? syncDto.rewards
      : syncDto.rewards.filter((reward) => reward.active);
    const [
      questItems,
      ruleItems,
      makeupItems,
      rewardItems,
      redemptionItems,
      activityItems,
      sharedCustomThemes,
    ] = await Promise.all([
      codec.decryptQuests(rawKey, syncDto.quests, jarId),
      codec.decryptHouseRules(rawKey, syncDto.rules, jarId),
      codec.decryptMakeups(rawKey, syncDto.makeups, jarId),
      codec.decryptRewards(rawKey, visibleRewards, jarId),
      codec.decryptRedemptions(rawKey, syncDto.redemptions, jarId),
      codec.decryptActivityEntries(rawKey, syncDto.activity.entries, jarId),
      codec.decryptCustomThemes(rawKey, syncDto.themes, jarId),
    ]);
    return {
      questItems,
      ruleItems,
      makeupItems,
      rewardItems,
      redemptionItems,
      activityItems,
      sharedCustomThemes,
      activityHasMore: syncDto.activity.hasMore,
    };
  }

  async function applyDecryptedSync(options: {
    readonly member: AuthenticatedMember;
    readonly jarId: string;
    readonly jarSummary: DecryptedJarSummaryItem | null;
    readonly jars: readonly DecryptedJarSummaryItem[];
    readonly instanceMembers: readonly InstanceMember[];
    readonly syncDto: Extract<SyncStateDto, { readonly initialized: true }>;
    readonly epoch: number;
    readonly clearCollectionsWhenNotReady: boolean;
  }): Promise<void> {
    const { member, jarId, jars, instanceMembers, epoch } = options;
    const activeSummary = options.jarSummary;
    const storedKey = await loadJarKey(member, jarId);
    if (epoch !== requestEpoch) {
      return;
    }
    let matchedKey: Uint8Array | null = null;
    if (storedKey !== null) {
      const fingerprint = await deps.cipher.computeFingerprint(storedKey);
      if (epoch !== requestEpoch) {
        return;
      }
      if (fingerprint === options.syncDto.household.keyFingerprint) {
        matchedKey = storedKey;
      }
    }
    if (matchedKey === null) {
      currentRawKey = null;
      setQueueState([]);
      setState({
        member,
        activeJarId: jarId,
        activeJarSummary: activeSummary,
        jars,
        instanceMembers,
        session: { kind: "needs_pairing", household: options.syncDto.household },
        isOffline: false,
        undoableAdjustment: null,
        ...(options.clearCollectionsWhenNotReady ? EMPTY_COLLECTIONS : {}),
      });
      return;
    }

    const queued = await deps.offlineQueue.load(jarDataScopeFor(member, jarId), matchedKey);
    if (epoch !== requestEpoch) {
      return;
    }
    setQueueState(queued);

    let effectiveSyncDto: Extract<SyncStateDto, { readonly initialized: true }> = options.syncDto;
    let wentOffline = false;
    if (queued.some((item) => item.status === "pending")) {
      wentOffline = await replayOfflineQueue(member, jarId, matchedKey, epoch);
      if (epoch !== requestEpoch) {
        return;
      }
      if (!wentOffline) {
        try {
          const refreshed =
            activeSummary !== null
              ? await deps.api.syncJarWorkspace(jarId, {
                  includeInactiveRewards: true,
                  activityLimit: DEFAULT_ACTIVITY_LIMIT,
                })
              : await deps.api.syncWorkspace({
                  includeInactiveRewards: true,
                  activityLimit: DEFAULT_ACTIVITY_LIMIT,
                });
          if (epoch !== requestEpoch) {
            return;
          }
          if (refreshed.initialized) {
            effectiveSyncDto = refreshed;
          }
        } catch (error) {
          if (isNetworkError(error)) {
            wentOffline = true;
          } else {
            throw error;
          }
        }
      }
    }

    beginCollectionSync();
    try {
      const includeInactiveRewards =
        activeSummary !== null
          ? isJarOrganizerRole(activeSummary.role)
          : member.slot === effectiveSyncDto.household.assignerSlot;
      const [profile, collections] = await Promise.all([
        codec.decryptProfile(matchedKey, effectiveSyncDto.household.encryptedProfile, jarId),
        decryptSyncCollections(matchedKey, effectiveSyncDto, includeInactiveRewards, jarId),
      ]);
      if (epoch !== requestEpoch) {
        return;
      }
      const baseWorkspace: OptimisticWorkspaceState = {
        household: effectiveSyncDto.household,
        questItems: collections.questItems,
        rewardItems: collections.rewardItems,
        redemptionItems: collections.redemptionItems,
        activityItems: collections.activityItems,
      };
      const overlaid: OptimisticWorkspaceState =
        wentOffline && offlineMutations.some((item) => item.status === "pending")
          ? applyPendingMutations(baseWorkspace, offlineMutations)
          : baseWorkspace;

      currentRawKey = matchedKey;
      const pendingApprovalsCount = countPendingApprovals(
        overlaid.questItems,
        collections.makeupItems,
        overlaid.redemptionItems,
      );
      const updatedSummary: DecryptedJarSummaryItem | null =
        activeSummary !== null
          ? withSyncedJarSummary(activeSummary, overlaid.household, profile, pendingApprovalsCount)
          : null;
      const nextJars: readonly DecryptedJarSummaryItem[] =
        updatedSummary !== null ? replaceJarSummary(jars, updatedSummary) : jars;

      const themePatch = applyReconciledTheme(
        state.activeThemeSelection,
        state.localCustomThemes,
        collections.sharedCustomThemes,
      );
      setState({
        member,
        activeJarId: jarId,
        activeJarSummary: updatedSummary,
        jars: nextJars,
        instanceMembers,
        session: {
          kind: "ready",
          household: overlaid.household,
          profile,
        },
        isOffline: wentOffline,
        liveConnected: wentOffline ? false : state.liveConnected,
        questItems: overlaid.questItems,
        ruleItems: collections.ruleItems,
        makeupItems: collections.makeupItems,
        rewardItems: overlaid.rewardItems,
        redemptionItems: overlaid.redemptionItems,
        activityItems: overlaid.activityItems,
        sharedCustomThemes: collections.sharedCustomThemes,
        activityHasMore: collections.activityHasMore,
        ...themePatch,
      });
      await persistOfflineCache(jarId);
    } finally {
      endCollectionSync();
    }
  }

  async function resolveAndApplySync(
    member: AuthenticatedMember,
    epoch: number,
    options: {
      readonly clearCollectionsWhenNotReady: boolean;
      readonly preferredJarId?: string;
      readonly skipJarListIfEmpty?: boolean;
    },
  ): Promise<void> {
    if (
      options.skipJarListIfEmpty === true &&
      state.session?.kind === "ready" &&
      state.activeJarSummary === null
    ) {
      const syncDto = await deps.api.syncWorkspace({
        includeInactiveRewards: true,
        activityLimit: DEFAULT_ACTIVITY_LIMIT,
      });
      if (epoch !== requestEpoch) {
        return;
      }
      if (!syncDto.initialized) {
        currentRawKey = null;
        setQueueState([]);
        setState({
          member,
          activeJarId: PRIMARY_JAR_ID,
          activeJarSummary: null,
          jars: [],
          session: { kind: "uninitialized" },
          isOffline: false,
          undoableAdjustment: null,
          ...(options.clearCollectionsWhenNotReady ? EMPTY_COLLECTIONS : {}),
        });
        return;
      }
      await applyDecryptedSync({
        member,
        jarId: PRIMARY_JAR_ID,
        jarSummary: null,
        jars: [],
        instanceMembers: state.instanceMembers,
        syncDto,
        epoch,
        clearCollectionsWhenNotReady: options.clearCollectionsWhenNotReady,
      });
      return;
    }

    const [membersDirectory, jarListDto] = await Promise.all([
      fetchInstanceMembersBestEffort(member),
      deps.api.listJars(),
    ]);
    if (epoch !== requestEpoch) {
      return;
    }

    const decryptedJars = await decryptJarSummaries(member, jarListDto.jars, membersDirectory);
    if (epoch !== requestEpoch) {
      return;
    }

    if (decryptedJars.length > 0) {
      const persistedJarId = deps.offlineCache.loadActiveJarId();
      const chosenSummary =
        (options.preferredJarId !== undefined
          ? decryptedJars.find((item) => item.jar.id === options.preferredJarId)
          : undefined) ??
        (persistedJarId !== null
          ? decryptedJars.find((item) => item.jar.id === persistedJarId)
          : undefined) ??
        decryptedJars.find((item) => item.jar.id === state.activeJarId) ??
        decryptedJars.find((item) => item.jar.id === PRIMARY_JAR_ID) ??
        decryptedJars.find((item) => item.jar.status === "active") ??
        decryptedJars[0];
      if (chosenSummary === undefined) {
        return;
      }
      deps.offlineCache.saveActiveJarId(chosenSummary.jar.id);
      const jarSync = await deps.api.syncJarWorkspace(chosenSummary.jar.id, {
        includeInactiveRewards: true,
        activityLimit: DEFAULT_ACTIVITY_LIMIT,
      });
      if (epoch !== requestEpoch) {
        return;
      }
      const refreshedSummary: DecryptedJarSummaryItem = {
        ...chosenSummary,
        jar: jarSync.jar,
        role: jarSync.role,
        members: jarSync.members,
      };
      const refreshedJars = decryptedJars.map((item) =>
        item.jar.id === refreshedSummary.jar.id ? refreshedSummary : item,
      );
      await applyDecryptedSync({
        member,
        jarId: refreshedSummary.jar.id,
        jarSummary: refreshedSummary,
        jars: refreshedJars,
        instanceMembers: membersDirectory,
        syncDto: jarSync,
        epoch,
        clearCollectionsWhenNotReady: options.clearCollectionsWhenNotReady,
      });
      return;
    }

    const syncDto = await deps.api.syncWorkspace({
      includeInactiveRewards: true,
      activityLimit: DEFAULT_ACTIVITY_LIMIT,
    });
    if (epoch !== requestEpoch) {
      return;
    }

    const isLegacySlotMember =
      member.memberId === undefined ||
      member.memberId === "member_a" ||
      member.memberId === "member_b";
    const hasActiveLegacyPair =
      membersDirectory.length === 0
        ? isLegacySlotMember
        : isLegacySlotMember &&
          membersDirectory.some((item) => item.id === "member_a" && item.revokedAt === null) &&
          membersDirectory.some((item) => item.id === "member_b" && item.revokedAt === null);

    if (!syncDto.initialized) {
      currentRawKey = null;
      setQueueState([]);
      const themePatch = options.clearCollectionsWhenNotReady
        ? applyReconciledTheme(state.activeThemeSelection, state.localCustomThemes, [])
        : {};
      setState({
        member,
        activeJarId: PRIMARY_JAR_ID,
        activeJarSummary: null,
        jars: [],
        instanceMembers: membersDirectory,
        session: { kind: hasActiveLegacyPair ? "uninitialized" : "no_jars" },
        isOffline: false,
        undoableAdjustment: null,
        ...(options.clearCollectionsWhenNotReady ? EMPTY_COLLECTIONS : {}),
        ...themePatch,
      });
      return;
    }

    if (!isLegacySlotMember) {
      currentRawKey = null;
      setQueueState([]);
      setState({
        member,
        activeJarId: PRIMARY_JAR_ID,
        activeJarSummary: null,
        jars: [],
        instanceMembers: membersDirectory,
        session: { kind: "no_jars" },
        isOffline: false,
        undoableAdjustment: null,
        ...(options.clearCollectionsWhenNotReady ? EMPTY_COLLECTIONS : {}),
      });
      return;
    }

    await applyDecryptedSync({
      member,
      jarId: PRIMARY_JAR_ID,
      jarSummary: null,
      jars: [],
      instanceMembers: membersDirectory,
      syncDto,
      epoch,
      clearCollectionsWhenNotReady: options.clearCollectionsWhenNotReady,
    });
  }

  async function syncWorkspaceOrPersistCache(
    rawKey: Uint8Array,
    assignerSlot: MemberSlot,
    epoch: number,
    jarId: string = state.activeJarId,
  ): Promise<void> {
    try {
      await syncWorkspaceData(rawKey, currentMemberIsAssigner(assignerSlot), epoch, jarId);
    } catch (_syncError) {
      if (epoch === requestEpoch && jarId === state.activeJarId) {
        await persistOfflineCache(jarId);
      }
    }
  }

  async function syncWorkspaceData(
    rawKey: Uint8Array,
    includeInactiveRewards: boolean,
    epoch: number,
    jarId: string = state.activeJarId,
  ): Promise<boolean> {
    const useJarEndpoint = state.activeJarSummary !== null;
    beginCollectionSync();
    try {
      const syncDto = useJarEndpoint
        ? await deps.api.syncJarWorkspace(jarId, {
            includeInactiveRewards,
            activityLimit: DEFAULT_ACTIVITY_LIMIT,
          })
        : await deps.api.syncWorkspace({
            includeInactiveRewards,
            activityLimit: DEFAULT_ACTIVITY_LIMIT,
          });
      if (!syncDto.initialized || epoch !== requestEpoch || jarId !== state.activeJarId) {
        return false;
      }
      const collections = await decryptSyncCollections(
        rawKey,
        syncDto,
        includeInactiveRewards,
        jarId,
      );
      if (epoch !== requestEpoch || jarId !== state.activeJarId) {
        return false;
      }
      const nextSession: SessionView | null =
        state.session?.kind === "ready"
          ? {
              kind: "ready",
              household: syncDto.household,
              profile: state.session.profile,
            }
          : state.session;
      const themePatch = applyReconciledTheme(
        state.activeThemeSelection,
        state.localCustomThemes,
        collections.sharedCustomThemes,
      );
      setState({
        session: nextSession,
        ...collections,
        ...themePatch,
      });
      await persistOfflineCache(jarId);
      return true;
    } finally {
      endCollectionSync();
    }
  }

  async function refreshJarsList(
    member: AuthenticatedMember,
    membersDirectory: readonly InstanceMember[] = state.instanceMembers,
  ): Promise<readonly DecryptedJarSummaryItem[]> {
    const jarListDto = await deps.api.listJars();
    const decrypted = await decryptJarSummaries(member, jarListDto.jars, membersDirectory);
    const activeSummary = decrypted.find((item) => item.jar.id === state.activeJarId) ?? null;
    setState({
      jars: decrypted,
      activeJarSummary: activeSummary,
    });
    return decrypted;
  }

  async function silentRefreshIfReady(): Promise<void> {
    if (state.member === null || !deps.onlineStatus.isOnline()) {
      return;
    }
    const myEpoch = requestEpoch;
    const member = state.member;
    try {
      await resolveAndApplySync(member, myEpoch, {
        clearCollectionsWhenNotReady: false,
        preferredJarId: state.activeJarId,
        skipJarListIfEmpty: true,
      });
    } catch (_error) {
      if (myEpoch === requestEpoch) {
        setState({ isOffline: !deps.onlineStatus.isOnline() });
      }
    }
  }

  async function silentRefreshJarSummaries(): Promise<void> {
    if (state.member === null || !deps.onlineStatus.isOnline()) {
      return;
    }
    const myEpoch = requestEpoch;
    const member = state.member;
    try {
      const jarListDto = await deps.api.listJars();
      if (myEpoch !== requestEpoch) {
        return;
      }
      const decrypted = await decryptJarSummaries(member, jarListDto.jars, state.instanceMembers);
      if (myEpoch !== requestEpoch) {
        return;
      }
      const activeSummary =
        decrypted.find((item) => item.jar.id === state.activeJarId) ?? state.activeJarSummary;
      setState({
        jars: decrypted,
        activeJarSummary: activeSummary,
      });
    } catch (_error) {
      if (myEpoch === requestEpoch) {
        setState({ isOffline: !deps.onlineStatus.isOnline() });
      }
    }
  }

  async function handleMembershipUpdated(): Promise<void> {
    if (state.member === null || !deps.onlineStatus.isOnline()) {
      return;
    }
    const myEpoch = requestEpoch;
    const member = state.member;
    try {
      const [membersDirectory, jarListDto] = await Promise.all([
        fetchInstanceMembersBestEffort(member),
        deps.api.listJars(),
      ]);
      if (myEpoch !== requestEpoch) {
        return;
      }
      const decrypted = await decryptJarSummaries(member, jarListDto.jars, membersDirectory);
      if (myEpoch !== requestEpoch) {
        return;
      }
      if (decrypted.length === 0) {
        nextEpoch();
        currentRawKey = null;
        setQueueState([]);
        setState({
          member,
          activeJarId: PRIMARY_JAR_ID,
          activeJarSummary: null,
          jars: [],
          instanceMembers: membersDirectory,
          session: { kind: "no_jars" },
          isOffline: false,
          undoableAdjustment: null,
          ...EMPTY_COLLECTIONS,
        });
        return;
      }

      const activeStillPresent = decrypted.find((item) => item.jar.id === state.activeJarId);
      if (
        activeStillPresent === undefined ||
        state.session === null ||
        state.session.kind === "no_jars"
      ) {
        const nextPreferred =
          decrypted.find((item) => item.jar.status === "active")?.jar.id ?? decrypted[0]?.jar.id;
        const epoch = nextEpoch();
        await resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: true,
          ...(nextPreferred !== undefined ? { preferredJarId: nextPreferred } : {}),
        });
        return;
      }

      setState({
        jars: decrypted,
        activeJarSummary: activeStillPresent,
        instanceMembers: membersDirectory,
      });
    } catch (error) {
      if (myEpoch !== requestEpoch) {
        return;
      }
      if (error instanceof ApiHttpError && (error.status === 401 || error.status === 403)) {
        nextEpoch();
        disconnectLiveSync?.();
        disconnectLiveSync = null;
        currentRawKey = null;
        setQueueState([]);
        setState({
          member: null,
          session: null,
          jars: [],
          activeJarSummary: null,
          liveConnected: false,
          undoableAdjustment: null,
          errorMessage: error.message,
          ...EMPTY_COLLECTIONS,
        });
        return;
      }
      setState({ isOffline: !deps.onlineStatus.isOnline() });
    }
  }

  function handleLiveSyncEvent(event: LiveSyncEvent): void {
    switch (event.type) {
      case "jar_updated":
      case "state_updated": {
        const targetJarId = event.jarId ?? PRIMARY_JAR_ID;
        if (targetJarId === state.activeJarId) {
          if (state.session?.kind === "ready" && state.session.household.version >= event.version) {
            return;
          }
          void silentRefreshIfReady();
          return;
        }
        const existing = state.jars.find((item) => item.jar.id === targetJarId);
        if (existing !== undefined && existing.jar.version >= event.version) {
          return;
        }
        void silentRefreshJarSummaries();
        return;
      }
      case "membership_updated": {
        void handleMembershipUpdated();
        return;
      }
    }
  }

  function attachLiveSync(): void {
    if (disconnectLiveSync !== null) {
      disconnectLiveSync();
      disconnectLiveSync = null;
    }
    disconnectLiveSync = deps.liveSync.connect({
      onEvent(event: LiveSyncEvent): void {
        handleLiveSyncEvent(event);
      },
      onMembershipRevoked(): void {
        nextEpoch();
        currentRawKey = null;
        setQueueState([]);
        setState({
          member: null,
          session: null,
          jars: [],
          activeJarSummary: null,
          liveConnected: false,
          undoableAdjustment: null,
          errorMessage: "Your household access has been revoked.",
          ...EMPTY_COLLECTIONS,
        });
      },
      onStatusChange(connected: boolean): void {
        setState({ liveConnected: connected });
      },
      onResume(): void {
        void silentRefreshIfReady();
      },
    });
  }

  async function loadAll(preferredJarId?: string): Promise<void> {
    const epoch = nextEpoch();
    beginLoad({ errorMessage: null, savedNotice: null });

    try {
      if (!deps.onlineStatus.isOnline()) {
        const restored = await tryRestoreOfflineCache(preferredJarId, epoch);
        if (epoch !== requestEpoch) {
          return;
        }
        if (!restored) {
          setState({
            errorMessage: "You are offline and no local copy is saved on this device yet.",
          });
        }
        return;
      }

      const currentMember = await deps.api.getCurrentMember();
      if (epoch !== requestEpoch) {
        return;
      }
      deps.offlineCache.saveLastMember(currentMember);
      await resolveAndApplySync(currentMember, epoch, {
        clearCollectionsWhenNotReady: true,
        ...(preferredJarId !== undefined ? { preferredJarId } : {}),
      });
      if (epoch === requestEpoch) {
        attachLiveSync();
      }
    } catch (error) {
      if (epoch !== requestEpoch) {
        return;
      }
      const restored = isNetworkError(error)
        ? await tryRestoreOfflineCache(preferredJarId, epoch)
        : false;
      if (epoch !== requestEpoch) {
        return;
      }
      if (!restored) {
        currentRawKey = null;
        setState({
          member: null,
          session: null,
          errorMessage: errorText(error, "Unable to load session."),
        });
      }
    } finally {
      endLoad();
    }
  }

  async function executeReversal(target: {
    readonly entryId: string;
    readonly kind: PointAdjustmentKind;
    readonly note: string | null;
    readonly idempotencyKey: string;
  }): Promise<boolean> {
    if (state.session?.kind !== "ready" || currentRawKey === null) {
      return false;
    }
    if (!guardNotArchived()) {
      return false;
    }
    if (inFlightReversalTargetId === target.entryId) {
      return false;
    }
    if (state.isOffline || !deps.onlineStatus.isOnline()) {
      setState({ errorMessage: "Reversing an adjustment requires an internet connection." });
      return false;
    }

    const epoch = nextEpoch();
    const jarId = state.activeJarId;
    const rawKey = currentRawKey;
    const profile = state.session.profile;
    const previousUndoable = state.undoableAdjustment;
    const clearingMatchingUndo = previousUndoable?.entryId === target.entryId;

    inFlightReversalTargetId = target.entryId;
    beginBusy({
      errorMessage: null,
      ...(clearingMatchingUndo ? { undoableAdjustment: null } : {}),
    });

    try {
      const reversalEntryId = deps.createId();
      const trimmedNote = target.note?.trim() ?? "";
      const rawReversalNote =
        trimmedNote.length > 0
          ? `Undo: ${trimmedNote}`.slice(0, 280)
          : target.kind === "bonus"
            ? "Undo bonus"
            : "Undo deduction";
      const { note, envelope } = await codec.encryptOptionalNote(
        rawKey,
        activityMetaAad(reversalEntryId, jarId),
        rawReversalNote,
      );
      const response = await deps.api.reversePointAdjustment(
        target.entryId,
        {
          entryId: reversalEntryId,
          encryptedMeta: envelope,
          idempotencyKey: target.idempotencyKey,
        },
        jarId,
      );
      if (epoch !== requestEpoch || jarId !== state.activeJarId) {
        return true;
      }
      const existingWithoutDuplicate = state.activityItems.filter(
        (item) => item.entry.id !== response.entry.id,
      );
      setState({
        session: { kind: "ready", household: response.household, profile },
        activityItems: [{ entry: response.entry, note }, ...existingWithoutDuplicate],
        undoableAdjustment: null,
      });
      await syncWorkspaceOrPersistCache(rawKey, response.household.assignerSlot, epoch, jarId);
      return true;
    } catch (error) {
      if (epoch === requestEpoch && jarId === state.activeJarId) {
        const isConflict = error instanceof ApiHttpError && error.status === 409;
        const errorPatch: Partial<AppStateSnapshot> = {
          errorMessage: errorText(error, "Failed to reverse adjustment."),
        };
        if (isConflict) {
          setState({ ...errorPatch, undoableAdjustment: null });
        } else if (clearingMatchingUndo && isNetworkError(error)) {
          setState({ ...errorPatch, undoableAdjustment: previousUndoable });
        } else {
          setState(errorPatch);
        }
      }
      return false;
    } finally {
      inFlightReversalTargetId = null;
      endBusy();
    }
  }

  return {
    getState(): AppStateSnapshot {
      return state;
    },

    subscribe(listener: (next: AppStateSnapshot) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async start(initialJarId?: string): Promise<void> {
      if (initialResolved.fellBack) {
        deps.themeStore.saveSelection(state.activeThemeSelection);
      }
      deps.themeStore.applyDefinition(state.resolvedTheme);
      const lockCfg = await deps.privacyLockService.loadConfig();
      setState({
        privacyLockConfig: lockCfg,
        isLocked: lockCfg.pinEnabled,
      });

      unsubscribeOnline = deps.onlineStatus.subscribe((online) => {
        setState({ isOffline: !online, liveConnected: online ? state.liveConnected : false });
        if (online) {
          void loadAll();
        }
      });

      const trimmedInitialJarId = initialJarId?.trim();
      await loadAll(
        trimmedInitialJarId !== undefined && trimmedInitialJarId.length > 0
          ? trimmedInitialJarId
          : undefined,
      );
    },

    dispose(): void {
      if (disconnectLiveSync !== null) {
        disconnectLiveSync();
        disconnectLiveSync = null;
      }
      if (unsubscribeOnline !== null) {
        unsubscribeOnline();
        unsubscribeOnline = null;
      }
      listeners.clear();
    },

    clearError(): void {
      setState({ errorMessage: null, savedNotice: null, previewNotice: null });
    },

    setPreviewAsEarner(enabled: boolean): boolean {
      if (!enabled) {
        if (state.previewAsEarner || state.previewNotice !== null) {
          setState({ previewAsEarner: false, previewNotice: null });
        }
        return true;
      }
      if (!canPreviewAsEarnerFor(state)) {
        return false;
      }
      setState({
        previewAsEarner: true,
        previewNotice: null,
        errorMessage: null,
        savedNotice: null,
      });
      return true;
    },

    dismissPreviewNotice(): void {
      if (state.previewNotice !== null) {
        setState({ previewNotice: null });
      }
    },

    async retrySyncConflict(id: string): Promise<void> {
      if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
        return;
      }
      if (!guardNotArchived()) {
        return;
      }
      const target = offlineMutations.find((item) => item.id === id && item.status === "failed");
      if (target === undefined) {
        return;
      }
      const member = state.member;
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const scope = jarDataScopeFor(member, jarId);
      const updatedQueue: readonly QueuedOfflineMutation[] = offlineMutations.map((item) =>
        item.id === id ? { ...item, status: "pending", errorMessage: null } : item,
      );
      await persistQueue(scope, rawKey, updatedQueue, jarId);
      if (!deps.onlineStatus.isOnline()) {
        setState({ isOffline: true, liveConnected: false });
        return;
      }
      const epoch = nextEpoch();
      const wentOffline = await replayOfflineQueue(member, jarId, rawKey, epoch);
      if (epoch !== requestEpoch || jarId !== state.activeJarId) {
        return;
      }
      if (wentOffline) {
        setState({ isOffline: true, liveConnected: false });
        return;
      }
      try {
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(state.session.household.assignerSlot),
          epoch,
          jarId,
        );
      } catch (_error) {
        if (epoch === requestEpoch) {
          setState({ isOffline: !deps.onlineStatus.isOnline() });
        }
      }
    },

    async dismissSyncConflict(id: string): Promise<void> {
      if (state.member === null || currentRawKey === null) {
        return;
      }
      if (!guardNotPreviewing()) {
        return;
      }
      const jarId = state.activeJarId;
      const remaining = offlineMutations.filter((item) => item.id !== id);
      await persistQueue(jarDataScopeFor(state.member, jarId), currentRawKey, remaining, jarId);
    },

    async clearCacheAndReload(): Promise<void> {
      if (!guardNotPreviewing()) {
        return;
      }
      const targetMember = state.member ?? deps.offlineCache.loadLastMember();
      const scope =
        targetMember !== null ? jarDataScopeFor(targetMember, state.activeJarId) : "household-key";
      await deps.cacheMaintenance.clearAppCachesAndReload(scope);
    },

    getRecoveryKey(): string | null {
      return currentRawKey === null ? null : encodeRecoveryKey(currentRawKey);
    },

    async generatePairingQr(): Promise<string | null> {
      if (currentRawKey === null) {
        return null;
      }
      return deps.qrGenerator.toDataUrl(formatQrPayload(currentRawKey));
    },

    exportHouseholdJson(): string | null {
      if (state.session?.kind !== "ready") {
        return null;
      }
      const { household, profile } = state.session;
      const exportPayload = {
        app: "Starjar",
        exportedAt: new Date(nowFn()).toISOString(),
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
        makeups: state.makeupItems.map((item) => ({
          id: item.makeup.id,
          ruleId: item.makeup.ruleId,
          title: item.payload.title,
          detail: item.payload.detail,
          pointsRestored: item.makeup.pointsRestored,
          status: item.makeup.status,
          pendingNote: item.pendingNote,
          lastFeedbackNote: item.lastFeedbackNote,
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
    },

    async switchDevMember(slot: MemberSlot): Promise<void> {
      setState({
        justInitialized: false,
        undoableAdjustment: null,
        previewAsEarner: false,
        previewNotice: null,
      });
      deps.api.setDevMemberOverride(slot);
      await loadAll();
    },

    async selectJar(jarId: string): Promise<void> {
      if (state.member === null) {
        return;
      }
      const member = state.member;
      const epoch = nextEpoch();
      setState({
        errorMessage: null,
        savedNotice: null,
        justInitialized: false,
        undoableAdjustment: null,
        previewAsEarner: false,
        previewNotice: null,
      });

      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        const restored = await tryRestoreOfflineCacheForJar(member, jarId, epoch);
        if (epoch !== requestEpoch) {
          return;
        }
        if (restored) {
          deps.offlineCache.saveActiveJarId(jarId);
        } else {
          setState({
            errorMessage: "You are offline and this Jar is not cached on this device yet.",
          });
        }
        return;
      }

      beginBusy();
      try {
        await resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: true,
          preferredJarId: jarId,
        });
      } catch (error) {
        if (epoch === requestEpoch) {
          const restored = isNetworkError(error)
            ? await tryRestoreOfflineCacheForJar(member, jarId, epoch)
            : false;
          if (epoch !== requestEpoch) {
            return;
          }
          if (restored) {
            deps.offlineCache.saveActiveJarId(jarId);
          } else {
            setState({ errorMessage: errorText(error, "Failed to switch Jar.") });
          }
        }
      } finally {
        endBusy();
      }
    },

    async createNewJar(
      input: CreateNewJarInput,
    ): Promise<{ readonly jarId: string; readonly backupCode: string } | null> {
      if (state.member === null) {
        return null;
      }
      if (!guardNotPreviewing()) {
        return null;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Creating a Jar requires an internet connection." });
        return null;
      }
      const member = state.member;
      const epoch = nextEpoch();
      beginBusy({ errorMessage: null, savedNotice: null, justInitialized: false });
      try {
        const validated = validateHouseholdProfile(input.profile);
        const newJarId = deps.createId();
        const rawKey = deps.cipher.generateRawKey();
        const keyFingerprint = await deps.cipher.computeFingerprint(rawKey);
        const encryptedProfile = await deps.cipher.encryptJson(
          rawKey,
          profileAad(newJarId),
          validated,
        );

        const created = await deps.api.createJar({
          id: newJarId,
          ...(input.earnerMemberId !== undefined ? { earnerMemberId: input.earnerMemberId } : {}),
          ...(input.earnerEmail !== undefined ? { earnerEmail: input.earnerEmail } : {}),
          ...(input.coOrganizerIds !== undefined && input.coOrganizerIds.length > 0
            ? { coOrganizerIds: input.coOrganizerIds }
            : {}),
          keyFingerprint,
          encryptedProfile,
          timezone: deps.platform.detectTimezone(),
        });

        await deps.keyStore.saveKey(jarKeyScopeFor(member, created.jar.id), rawKey);
        const backupCode = encodeRecoveryKey(rawKey);

        let copyWarning: string | null = null;
        if (input.copyFrom !== undefined && input.copyFrom !== null) {
          const { sourceJarId, copyTasks, copyRules, copyRewards } = input.copyFrom;
          if (copyTasks || copyRules || copyRewards) {
            try {
              const sourceKey = await loadJarKey(member, sourceJarId);
              if (sourceKey === null) {
                copyWarning =
                  "Jar created, but items could not be copied because the source Jar is not linked on this device.";
              } else {
                const sourceSync = await deps.api.syncJarWorkspace(sourceJarId, {
                  includeArchivedQuests: false,
                  includeClearedMakeups: false,
                  includeInactiveRewards: false,
                  activityLimit: 1,
                });
                const sourceFingerprint = await deps.cipher.computeFingerprint(sourceKey);
                if (sourceFingerprint !== sourceSync.jar.keyFingerprint) {
                  copyWarning =
                    "Jar created, but items could not be copied because the source Jar key did not match.";
                } else {
                  if (copyTasks) {
                    const sourceQuests = await codec.decryptQuests(
                      sourceKey,
                      sourceSync.quests,
                      sourceJarId,
                    );
                    for (const item of sourceQuests) {
                      const copiedQuestId = deps.createId();
                      const encryptedPayload = await deps.cipher.encryptJson(
                        rawKey,
                        questPayloadAad(copiedQuestId, created.jar.id),
                        item.payload,
                      );
                      await deps.api.createQuest(
                        {
                          id: copiedQuestId,
                          encryptedPayload,
                          points: item.quest.points,
                          requiresApproval: item.quest.requiresApproval,
                          recurrence: item.quest.recurrence,
                        },
                        created.jar.id,
                      );
                    }
                  }
                  if (copyRules) {
                    const sourceRules = await codec.decryptHouseRules(
                      sourceKey,
                      sourceSync.rules,
                      sourceJarId,
                    );
                    for (const item of sourceRules) {
                      const copiedRuleId = deps.createId();
                      const encryptedPayload = await deps.cipher.encryptJson(
                        rawKey,
                        rulePayloadAad(copiedRuleId, created.jar.id),
                        item.payload,
                      );
                      await deps.api.createHouseRule(
                        {
                          id: copiedRuleId,
                          encryptedPayload,
                          defaultBonusPoints: item.rule.defaultBonusPoints,
                          defaultDeductionPoints: item.rule.defaultDeductionPoints,
                        },
                        created.jar.id,
                      );
                    }
                  }
                  if (copyRewards) {
                    const sourceRewards = await codec.decryptRewards(
                      sourceKey,
                      sourceSync.rewards.filter((reward) => reward.active),
                      sourceJarId,
                    );
                    for (const item of sourceRewards) {
                      const copiedRewardId = deps.createId();
                      const encryptedPayload = await deps.cipher.encryptJson(
                        rawKey,
                        rewardPayloadAad(copiedRewardId, created.jar.id),
                        item.payload,
                      );
                      await deps.api.createReward(
                        {
                          id: copiedRewardId,
                          encryptedPayload,
                          cost: item.reward.cost,
                          stockRemaining: item.reward.stockRemaining,
                          cooldownHours: item.reward.cooldownHours,
                        },
                        created.jar.id,
                      );
                    }
                  }
                }
              }
            } catch (_copyError) {
              copyWarning =
                "Jar created, but some items could not be copied from the source Jar. You can add them manually.";
            }
          }
        }

        deps.offlineCache.saveActiveJarId(created.jar.id);
        await resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: true,
          preferredJarId: created.jar.id,
        });
        if (epoch === requestEpoch && copyWarning !== null) {
          setState({ errorMessage: copyWarning });
        }
        return { jarId: created.jar.id, backupCode };
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to create Jar.") });
        }
        return null;
      } finally {
        endBusy();
      }
    },

    async setJarArchived(jarId: string, archived: boolean): Promise<boolean> {
      if (state.member === null) {
        return false;
      }
      if (!guardNotPreviewing()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Updating Jar status requires an internet connection." });
        return false;
      }
      const member = state.member;
      const epoch = nextEpoch();
      beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await deps.api.archiveJar(jarId, archived);
        if (archived && jarId === state.activeJarId) {
          setState({ undoableAdjustment: null });
        }
        await resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: false,
          preferredJarId: state.activeJarId,
        });
        if (epoch === requestEpoch) {
          setState({
            savedNotice: archived ? "Jar archived as read-only." : "Jar restored.",
          });
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({
            errorMessage: errorText(
              error,
              archived ? "Failed to archive Jar." : "Failed to restore Jar.",
            ),
          });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async deleteJar(jarId: string): Promise<boolean> {
      if (state.member === null) {
        return false;
      }
      if (!guardNotPreviewing()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Deleting a Jar requires an internet connection." });
        return false;
      }
      const member = state.member;
      const epoch = nextEpoch();
      beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await deps.api.deleteJar(jarId);
        await Promise.all([
          clearJarKey(member, jarId),
          deps.offlineCache.clear(jarDataScopeFor(member, jarId)),
          deps.offlineQueue.clear(jarDataScopeFor(member, jarId)),
        ]);
        const remaining = state.jars.filter((item) => item.jar.id !== jarId);
        const nextPreferred =
          state.activeJarId === jarId
            ? (remaining.find((item) => item.jar.status === "active")?.jar.id ??
              remaining[0]?.jar.id ??
              PRIMARY_JAR_ID)
            : state.activeJarId;
        await resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: true,
          preferredJarId: nextPreferred,
        });
        if (epoch === requestEpoch) {
          setState({ savedNotice: "Jar deleted." });
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to delete Jar.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async addCoOrganizer(
      jarId: string,
      input: { readonly memberId?: string; readonly email?: string },
    ): Promise<boolean> {
      if (state.member === null) {
        return false;
      }
      if (!guardNotPreviewing()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Adding a Co-Organizer requires an internet connection." });
        return false;
      }
      const member = state.member;
      const epoch = nextEpoch();
      beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await deps.api.addJarMember(jarId, input);
        await resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: false,
          preferredJarId: state.activeJarId,
        });
        if (epoch === requestEpoch) {
          setState({ savedNotice: "Co-Organizer added." });
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to add Co-Organizer.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async removeCoOrganizer(jarId: string, memberId: string): Promise<boolean> {
      if (state.member === null) {
        return false;
      }
      if (!guardNotPreviewing()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Removing a Co-Organizer requires an internet connection." });
        return false;
      }
      const member = state.member;
      const epoch = nextEpoch();
      beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await deps.api.removeJarMember(jarId, memberId);
        await resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: false,
          preferredJarId: state.activeJarId,
        });
        if (epoch === requestEpoch) {
          setState({ savedNotice: "Co-Organizer removed." });
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to remove Co-Organizer.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async loadInstanceMembers(): Promise<void> {
      if (
        state.member === null ||
        (state.member.isAdmin !== true && state.member.canCreateJars !== true)
      ) {
        return;
      }
      setState({ loadingMembers: true });
      try {
        const dto = await deps.api.listMembers();
        setState({ instanceMembers: dto.members });
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to load members.") });
      } finally {
        setState({ loadingMembers: false });
      }
    },

    async inviteInstanceMember(input: {
      readonly email: string;
      readonly canCreateJars?: boolean;
    }): Promise<boolean> {
      if (state.member === null) {
        return false;
      }
      if (!guardNotPreviewing()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Inviting a member requires an internet connection." });
        return false;
      }
      beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await deps.api.inviteMember(input);
        const dto = await deps.api.listMembers();
        setState({
          instanceMembers: dto.members,
          savedNotice: "Member invited.",
        });
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to invite member.") });
        return false;
      } finally {
        endBusy();
      }
    },

    async setMemberCanCreateJars(memberId: string, canCreateJars: boolean): Promise<boolean> {
      if (state.member === null) {
        return false;
      }
      if (!guardNotPreviewing()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Updating permissions requires an internet connection." });
        return false;
      }
      beginBusy({ errorMessage: null, savedNotice: null });
      try {
        const updated = await deps.api.updateMemberPermissions(memberId, { canCreateJars });
        setState({
          instanceMembers: state.instanceMembers.map((item) =>
            item.id === updated.member.id ? updated.member : item,
          ),
          savedNotice: "Permissions updated.",
        });
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to update permissions.") });
        return false;
      } finally {
        endBusy();
      }
    },

    async revokeInstanceMember(memberId: string): Promise<boolean> {
      if (state.member === null) {
        return false;
      }
      if (!guardNotPreviewing()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Revoking a member requires an internet connection." });
        return false;
      }
      const member = state.member;
      beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await deps.api.revokeMember(memberId);
        const dto = await deps.api.listMembers();
        setState({
          instanceMembers: dto.members,
          savedNotice: "Member access revoked.",
        });
        await refreshJarsList(member, dto.members);
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to revoke member.") });
        return false;
      } finally {
        endBusy();
      }
    },

    async initializeHousehold(
      assignerSlot: MemberSlot,
      profile: HouseholdProfile = DEFAULT_HOUSEHOLD_PROFILE,
    ): Promise<boolean> {
      if (state.member === null) {
        return false;
      }
      const epoch = nextEpoch();
      const member = state.member;
      beginBusy({ errorMessage: null });
      try {
        const validated = validateHouseholdProfile(profile);
        const rawKey = deps.cipher.generateRawKey();
        const keyFingerprint = await deps.cipher.computeFingerprint(rawKey);
        const encryptedProfile = await deps.cipher.encryptJson(
          rawKey,
          profileAad(PRIMARY_JAR_ID),
          validated,
        );
        const dto = await deps.api.initializeHousehold({
          assignerSlot,
          keyFingerprint,
          encryptedProfile,
          timezone: deps.platform.detectTimezone(),
        });
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household initialization failed.");
        }
        await deps.keyStore.saveKey(jarKeyScopeFor(member, PRIMARY_JAR_ID), rawKey);
        deps.offlineCache.saveActiveJarId(PRIMARY_JAR_ID);
        if (epoch !== requestEpoch) {
          return true;
        }
        currentRawKey = rawKey;
        setState({
          activeJarId: PRIMARY_JAR_ID,
          session: { kind: "ready", household: dto.household, profile: validated },
          justInitialized: true,
        });
        await refreshJarsList(member);
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(dto.household.assignerSlot),
          epoch,
          PRIMARY_JAR_ID,
        );
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Could not create household.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async pairWithKeyInput(rawInput: string): Promise<boolean> {
      if (state.member === null || state.session?.kind !== "needs_pairing") {
        return false;
      }
      const epoch = nextEpoch();
      const member = state.member;
      const jarId = state.activeJarId;
      const expectedHousehold = state.session.household;
      beginBusy({ errorMessage: null });
      try {
        const rawKey = parseQrPayload(rawInput);
        const fingerprint = await deps.cipher.computeFingerprint(rawKey);
        if (fingerprint !== expectedHousehold.keyFingerprint) {
          throw new DomainError(
            "INVALID_INPUT",
            "This backup code does not match this household. Check the code and try again.",
          );
        }
        const decryptedProfile = await codec.decryptProfile(
          rawKey,
          expectedHousehold.encryptedProfile,
          jarId,
        );
        await deps.keyStore.saveKey(jarKeyScopeFor(member, jarId), rawKey);
        deps.offlineCache.saveActiveJarId(jarId);
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        currentRawKey = rawKey;
        setState({
          session: { kind: "ready", household: expectedHousehold, profile: decryptedProfile },
          justInitialized: false,
        });
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(expectedHousehold.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Could not link device.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async updateProfile(profile: HouseholdProfile): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const epoch = nextEpoch();
      beginBusy({ errorMessage: null, savedNotice: null });
      try {
        const mergedQuickNotes = profile.quickNotes ?? state.session.profile.quickNotes;
        const validated = validateHouseholdProfile({
          ...profile,
          ...(mergedQuickNotes !== undefined ? { quickNotes: mergedQuickNotes } : {}),
        });
        const encryptedProfile = await deps.cipher.encryptJson(
          rawKey,
          profileAad(jarId),
          validated,
        );
        const dto = await deps.api.updateHouseholdProfile({ encryptedProfile }, jarId);
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({
            session: { kind: "ready", household: dto.household, profile: validated },
            savedNotice: "Household labels saved.",
          });
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to save labels.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async setPauseMode(paused: boolean): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null, savedNotice: null });
      try {
        const dto = await deps.api.setPauseMode(paused, jarId);
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: { kind: "ready", household: dto.household, profile },
          savedNotice: paused
            ? "Pause mode is on. Recurring streaks are protected."
            : "Pause mode is off.",
        });
        if (!paused) {
          const questsDto = await deps.api.listQuests(false, jarId);
          const quests = await codec.decryptQuests(rawKey, questsDto.quests, jarId);
          if (epoch === requestEpoch && jarId === state.activeJarId) {
            setState({ questItems: quests });
          }
        }
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to update pause mode.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async pinGoalReward(rewardId: string | null): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Pinning a goal requires an internet connection." });
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const previousSession = state.session;
      const profile = previousSession.profile;
      beginBusy({
        errorMessage: null,
        session: {
          kind: "ready",
          household: { ...previousSession.household, pinnedRewardId: rewardId },
          profile,
        },
      });
      try {
        const dto = await deps.api.setPinnedReward(rewardId, jarId);
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({
            session: { kind: "ready", household: dto.household, profile },
          });
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({
            session: previousSession,
            errorMessage: errorText(error, "Failed to update pinned goal."),
          });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async saveQuickNotes(presets: readonly QuickNotePreset[]): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const epoch = nextEpoch();
      beginBusy({ errorMessage: null });
      try {
        const validatedPresets = validateQuickNotePresets(presets);
        const nextProfile = validateHouseholdProfile({
          ...state.session.profile,
          quickNotes: validatedPresets,
        });
        const encryptedProfile = await deps.cipher.encryptJson(
          rawKey,
          profileAad(jarId),
          nextProfile,
        );
        const dto = await deps.api.updateHouseholdProfile({ encryptedProfile }, jarId);
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({
            session: { kind: "ready", household: dto.household, profile: nextProfile },
          });
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to save quick notes.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async adjustPoints(input: {
      readonly kind: PointAdjustmentKind;
      readonly amount: number;
      readonly note: string;
    }): Promise<boolean> {
      if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      const actorSlot = effectiveActorSlot();
      let payload: Extract<OfflineMutationPayload, { readonly kind: "adjust_points" }>;
      try {
        const amount = validatePositivePointAmount(input.amount);
        const entryId = deps.createId();
        const { note, envelope } = await codec.encryptOptionalNote(
          rawKey,
          activityMetaAad(entryId, jarId),
          input.note,
        );
        payload = {
          kind: "adjust_points",
          idempotencyKey: deps.createId(),
          adjustmentKind: input.kind,
          amount,
          entryId,
          encryptedMeta: envelope,
          note,
          actorSlot,
        };
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to adjust points.") });
        return false;
      }

      return executeOptimisticMutation({
        payload,
        summary: formatMutationSummary(payload, profile.currencyName),
        fallbackError: "Failed to adjust points.",
        sendOnline: () =>
          deps.api.adjustPoints(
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
          setState({
            session: { kind: "ready", household: response.household, profile: currentProfile },
            activityItems: [
              { entry: response.entry, note: payload.note },
              ...rollback.activityItems,
            ],
            undoableAdjustment: {
              entryId: response.entry.id,
              kind: payload.adjustmentKind,
              amount: payload.amount,
              note: payload.note,
              reversalIdempotencyKey: deps.createId(),
            },
          });
          await persistOfflineCache(jarId);
          const sign = payload.adjustmentKind === "bonus" ? "+" : "-";
          push.sendBestEffort(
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
    },

    async undoLastAdjustment(): Promise<boolean> {
      const target = state.undoableAdjustment;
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
      const idempotencyKey =
        state.undoableAdjustment?.entryId === item.entry.id
          ? state.undoableAdjustment.reversalIdempotencyKey
          : deps.createId();
      return executeReversal({
        entryId: item.entry.id,
        kind,
        note: item.note,
        idempotencyKey,
      });
    },

    dismissUndoToast(): void {
      if (state.undoableAdjustment !== null) {
        setState({ undoableAdjustment: null });
      }
    },

    async reactToActivity(entryId: string, reaction: ActivityReaction): Promise<boolean> {
      if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Reactions require an internet connection." });
        return false;
      }
      const targetItem = state.activityItems.find((item) => item.entry.id === entryId);
      if (targetItem === undefined) {
        return false;
      }

      const jarId = state.activeJarId;
      const memberSlot = effectiveActorSlot();
      const currentMemberId = state.member.memberId ?? memberSlot;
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
              { memberId: currentMemberId, memberSlot, reaction: nextReaction, updatedAt: nowFn() },
            ];

      setState({
        errorMessage: null,
        activityItems: state.activityItems.map((item) =>
          item.entry.id === entryId
            ? { ...item, entry: { ...item.entry, reactions: optimisticReactions } }
            : item,
        ),
      });

      const epoch = requestEpoch;
      try {
        const response = await deps.api.setActivityReaction(entryId, nextReaction, jarId);
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: {
            kind: "ready",
            household: {
              ...state.session.household,
              version: Math.max(state.session.household.version, response.version),
            },
            profile: state.session.profile,
          },
          activityItems: state.activityItems.map((item) =>
            item.entry.id === response.entry.id ? { ...item, entry: response.entry } : item,
          ),
        });
        await persistOfflineCache(jarId);
        return true;
      } catch (error) {
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({
            errorMessage: errorText(error, "Failed to save reaction."),
            activityItems: state.activityItems.map((item) =>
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
      if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const member = state.member;
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const response = await deps.api.swapRoles(
          {
            balanceMode,
            resetEntryId: deps.createId(),
            swapEntryId: deps.createId(),
            idempotencyKey: deps.createId(),
          },
          jarId,
        );
        const newActivityItems = await codec.decryptActivityEntries(
          rawKey,
          [...response.entries].reverse(),
          jarId,
        );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        const existingIds = new Set(newActivityItems.map((item) => item.entry.id));
        const mergedActivity = [
          ...newActivityItems,
          ...state.activityItems.filter((item) => !existingIds.has(item.entry.id)),
        ];

        setState({
          session: { kind: "ready", household: response.household, profile },
          activityItems: mergedActivity,
          undoableAdjustment: null,
        });

        await refreshJarsList(member);
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }

        const [questsDto, shopDto] = await Promise.all([
          deps.api.listQuests(false, jarId),
          deps.api.listShop(currentMemberIsAssigner(response.household.assignerSlot), jarId),
        ]);
        const [quests, rewards, redemptions] = await Promise.all([
          codec.decryptQuests(rawKey, questsDto.quests, jarId),
          codec.decryptRewards(rawKey, shopDto.rewards, jarId),
          codec.decryptRedemptions(rawKey, shopDto.redemptions, jarId),
        ]);
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({ questItems: quests, rewardItems: rewards, redemptionItems: redemptions });
          await persistOfflineCache(jarId);
        }

        push.sendBestEffort(
          rawKey,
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
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to swap roles.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async refreshActivity(): Promise<void> {
      if (state.session?.kind !== "ready" || currentRawKey === null || state.isOffline) {
        return;
      }
      const epoch = requestEpoch;
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      beginActivityLoad();
      try {
        const page = await deps.api.listActivity(30, undefined, jarId);
        const items = await codec.decryptActivityEntries(rawKey, page.entries, jarId);
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({ activityItems: items, activityHasMore: page.hasMore });
        }
      } catch (error) {
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({ errorMessage: errorText(error, "Failed to refresh history.") });
        }
      } finally {
        endActivityLoad();
      }
    },

    async loadMoreActivity(): Promise<void> {
      if (
        state.session?.kind !== "ready" ||
        currentRawKey === null ||
        state.loadingActivity ||
        state.isOffline
      ) {
        return;
      }
      const lastSeq = state.activityItems[state.activityItems.length - 1]?.entry.seq;
      if (lastSeq === undefined) {
        return;
      }
      const epoch = requestEpoch;
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      beginActivityLoad();
      try {
        const page = await deps.api.listActivity(30, lastSeq, jarId);
        const items = await codec.decryptActivityEntries(rawKey, page.entries, jarId);
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({
            activityItems: [...state.activityItems, ...items],
            activityHasMore: page.hasMore,
          });
        }
      } catch (error) {
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({ errorMessage: errorText(error, "Failed to load more history.") });
        }
      } finally {
        endActivityLoad();
      }
    },

    async saveQuest(questId: string | null, draft: QuestDraftInput): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const household = state.session.household;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const payload = validateQuestPayload({
          title: draft.title,
          description: draft.description,
        });
        const points = validatePositivePointAmount(draft.points);
        const recurrence = validateRecurrenceSchedule(draft.recurrence);
        const targetId = questId ?? deps.createId();
        const encryptedPayload = await deps.cipher.encryptJson(
          rawKey,
          questPayloadAad(targetId, jarId),
          payload,
        );
        const result =
          questId === null
            ? await deps.api.createQuest(
                {
                  id: targetId,
                  encryptedPayload,
                  points,
                  requiresApproval: draft.requiresApproval,
                  recurrence,
                },
                jarId,
              )
            : await deps.api.updateQuest(
                questId,
                {
                  encryptedPayload,
                  points,
                  requiresApproval: draft.requiresApproval,
                  recurrence,
                },
                jarId,
              );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const questsDto = await deps.api.listQuests(false, jarId);
        const quests = await codec.decryptQuests(rawKey, questsDto.quests, jarId);
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({ questItems: quests });
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to save task.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async archiveQuest(questId: string): Promise<boolean> {
      if (state.session?.kind !== "ready") {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const jarId = state.activeJarId;
      const epoch = nextEpoch();
      const household = state.session.household;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const result = await deps.api.archiveQuest(questId, jarId);
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({
            session: {
              kind: "ready",
              household: { ...household, version: result.version },
              profile,
            },
            questItems: state.questItems.filter((item) => item.quest.id !== questId),
          });
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to archive task.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async completeQuest(item: DecryptedQuestItem, rawNote: string): Promise<boolean> {
      if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      const actorSlot = effectiveActorSlot();
      let payload: Extract<OfflineMutationPayload, { readonly kind: "complete_quest" }>;
      try {
        const entryId = deps.createId();
        const submissionId = deps.createId();
        const note = validateOptionalNote(rawNote);
        const encryptedNote =
          note === null
            ? null
            : await deps.cipher.encryptJson(
                rawKey,
                questNoteAad(item.quest.id, "pending_note", jarId),
                {
                  note,
                },
              );
        const activityNote = note !== null ? `${item.payload.title}: ${note}` : item.payload.title;
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId, jarId),
          { note: activityNote },
        );
        payload = {
          kind: "complete_quest",
          idempotencyKey: deps.createId(),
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
        setState({ errorMessage: errorText(error, "Task update failed.") });
        return false;
      }

      return executeOptimisticMutation({
        payload,
        summary: formatMutationSummary(payload, profile.currencyName),
        fallbackError: "Task update failed.",
        sendOnline: () =>
          deps.api.completeQuest(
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
          setState({
            session: { kind: "ready", household: response.household, profile: currentProfile },
          });
          if (payload.requiresApproval) {
            push.sendBestEffort(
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
          await syncWorkspaceOrPersistCache(key, response.household.assignerSlot, epoch, jarId);
        },
      });
    },

    async approveQuest(item: DecryptedQuestItem, rawApprovalNote = ""): Promise<boolean> {
      if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      const actorSlot = effectiveActorSlot();
      let payload: Extract<OfflineMutationPayload, { readonly kind: "approve_quest" }>;
      try {
        const entryId = deps.createId();
        const { note: approvalNote, envelope: encryptedApprovalNote } =
          await codec.encryptOptionalNote(
            rawKey,
            questNoteAad(item.quest.id, "approval_note", jarId),
            rawApprovalNote,
          );
        const activityNote =
          approvalNote !== null
            ? `${item.payload.title}: ${approvalNote}`
            : item.pendingNote !== null
              ? `${item.payload.title}: ${item.pendingNote}`
              : item.payload.title;
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId, jarId),
          { note: activityNote },
        );
        payload = {
          kind: "approve_quest",
          idempotencyKey: deps.createId(),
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
        setState({ errorMessage: errorText(error, "Failed to approve task.") });
        return false;
      }

      return executeOptimisticMutation({
        payload,
        summary: formatMutationSummary(payload, profile.currencyName),
        fallbackError: "Failed to approve task.",
        sendOnline: () =>
          deps.api.approveQuest(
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
          setState({
            session: { kind: "ready", household: response.household, profile: currentProfile },
          });
          push.sendBestEffort(
            key,
            "quest_approved",
            {
              title: `${currentProfile.currencyEmoji} +${payload.points} ${currentProfile.currencyName}`,
              body: payload.approvalNote ?? `Approved: ${payload.questTitle}`,
              url: "/",
            },
            jarId,
          );
          await syncWorkspaceOrPersistCache(key, response.household.assignerSlot, epoch, jarId);
        },
      });
    },

    async rejectQuest(item: DecryptedQuestItem, rawNote: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const { note, envelope } = await codec.encryptOptionalNote(
          rawKey,
          questNoteAad(item.quest.id, "rejection_note", jarId),
          rawNote,
        );
        const response = await deps.api.rejectQuest(
          item.quest.id,
          {
            encryptedRejectionNote: envelope,
          },
          jarId,
        );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        push.sendBestEffort(
          rawKey,
          "quest_rejected",
          {
            title: "Task sent back",
            body: note ?? item.payload.title,
            url: "/",
          },
          jarId,
        );
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to send task back.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async saveHouseRule(ruleId: string | null, draft: HouseRuleDraftInput): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const household = state.session.household;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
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
        const targetId = ruleId ?? deps.createId();
        const encryptedPayload = await deps.cipher.encryptJson(
          rawKey,
          rulePayloadAad(targetId, jarId),
          payload,
        );
        const result =
          ruleId === null
            ? await deps.api.createHouseRule(
                {
                  id: targetId,
                  encryptedPayload,
                  defaultBonusPoints,
                  defaultDeductionPoints,
                },
                jarId,
              )
            : await deps.api.updateHouseRule(
                ruleId,
                {
                  encryptedPayload,
                  defaultBonusPoints,
                  defaultDeductionPoints,
                },
                jarId,
              );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const rulesDto = await deps.api.listHouseRules(jarId);
        const rules = await codec.decryptHouseRules(rawKey, rulesDto.rules, jarId);
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({ ruleItems: rules });
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to save house rule.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async deleteHouseRule(ruleId: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const jarId = state.activeJarId;
      const epoch = nextEpoch();
      const household = state.session.household;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const result = await deps.api.deleteHouseRule(ruleId, jarId);
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({
            session: {
              kind: "ready",
              household: { ...household, version: result.version },
              profile,
            },
            ruleItems: state.ruleItems.filter((item) => item.rule.id !== ruleId),
          });
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to delete house rule.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async recordRuleBonus(item: DecryptedHouseRuleItem): Promise<boolean> {
      const amount = item.rule.defaultBonusPoints ?? 5;
      return this.adjustPoints({
        kind: "bonus",
        amount,
        note: item.payload.title,
      });
    },

    async recordRuleSlip(item: DecryptedHouseRuleItem, input: RuleSlipInput): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      if (!input.createMakeup) {
        let combinedNote: string;
        try {
          const validatedNote = validateOptionalNote(input.note);
          combinedNote = (
            validatedNote !== null ? `${item.payload.title}: ${validatedNote}` : item.payload.title
          ).slice(0, 280);
        } catch (error) {
          setState({ errorMessage: errorText(error, "Failed to record rule slip.") });
          return false;
        }
        return this.adjustPoints({
          kind: "deduction",
          amount: input.amount,
          note: combinedNote,
        });
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({
          errorMessage: "Assigning a make-up task requires an internet connection.",
        });
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const amount = validatePositivePointAmount(input.amount);
        const validatedNote = validateOptionalNote(input.note);
        const makeupPayload = validateMakeupPayload({
          title: input.makeupTitle,
          detail: input.makeupDetail,
        });
        const makeupPointsRestored = validatePointsRestored(input.makeupPointsRestored);

        const entryId = deps.createId();
        const combinedNote = (
          validatedNote !== null ? `${item.payload.title}: ${validatedNote}` : item.payload.title
        ).slice(0, 280);
        const encryptedMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId, jarId),
          {
            note: combinedNote,
          },
        );
        const adjustResponse = await deps.api.adjustPoints(
          {
            kind: "deduction",
            amount,
            entryId,
            encryptedMeta,
            idempotencyKey: deps.createId(),
          },
          jarId,
        );

        const makeupId = deps.createId();
        const encryptedMakeupPayload = await deps.cipher.encryptJson(
          rawKey,
          makeupPayloadAad(makeupId, jarId),
          makeupPayload,
        );
        const created = await deps.api.createMakeup(
          {
            id: makeupId,
            ruleId: item.rule.id,
            encryptedPayload: encryptedMakeupPayload,
            pointsRestored: makeupPointsRestored,
          },
          jarId,
        );

        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        const nextHousehold = { ...adjustResponse.household, version: created.version };
        setState({
          session: { kind: "ready", household: nextHousehold, profile },
        });
        push.sendBestEffort(
          rawKey,
          "points_adjusted",
          {
            title: `-${amount} ${profile.currencyEmoji} ${profile.currencyName}`,
            body: combinedNote,
            url: "/",
          },
          jarId,
        );
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(nextHousehold.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to record rule slip.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async createMakeup(draft: MakeupDraftInput): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const household = state.session.household;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const payload = validateMakeupPayload({ title: draft.title, detail: draft.detail });
        const pointsRestored = validatePointsRestored(draft.pointsRestored);
        const makeupId = deps.createId();
        const encryptedPayload = await deps.cipher.encryptJson(
          rawKey,
          makeupPayloadAad(makeupId, jarId),
          payload,
        );
        const result = await deps.api.createMakeup(
          {
            id: makeupId,
            ruleId: draft.ruleId ?? null,
            encryptedPayload,
            pointsRestored,
          },
          jarId,
        );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const makeupsDto = await deps.api.listMakeups(false, jarId);
        const makeups = await codec.decryptMakeups(rawKey, makeupsDto.makeups, jarId);
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({ makeupItems: makeups });
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to assign make-up task.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async submitMakeupDone(item: DecryptedMakeupItem, rawNote = ""): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const { note, envelope } = await codec.encryptOptionalNote(
          rawKey,
          makeupNoteAad(item.makeup.id, "pending_note", jarId),
          rawNote,
        );
        const response = await deps.api.submitMakeupDone(
          item.makeup.id,
          {
            encryptedNote: envelope,
          },
          jarId,
        );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        push.sendBestEffort(
          rawKey,
          "quest_submitted",
          {
            title: "Make-up ready for sign-off",
            body: note !== null ? `${item.payload.title}: ${note}` : item.payload.title,
            url: "/",
          },
          jarId,
        );
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to submit make-up task.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async signOffMakeup(item: DecryptedMakeupItem): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const entryId = deps.createId();
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId, jarId),
          { note: item.payload.title },
        );
        const response = await deps.api.signOffMakeup(
          item.makeup.id,
          {
            entryId,
            encryptedActivityMeta,
            idempotencyKey: deps.createId(),
          },
          jarId,
        );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        push.sendBestEffort(
          rawKey,
          "quest_approved",
          {
            title:
              item.makeup.pointsRestored > 0
                ? `Make-up cleared +${item.makeup.pointsRestored} ${profile.currencyEmoji}`
                : "Make-up cleared",
            body: item.payload.title,
            url: "/",
          },
          jarId,
        );
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to sign off on make-up task.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async sendBackMakeup(item: DecryptedMakeupItem, rawNote: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const { note, envelope } = await codec.encryptOptionalNote(
          rawKey,
          makeupNoteAad(item.makeup.id, "feedback_note", jarId),
          rawNote,
        );
        const response = await deps.api.sendBackMakeup(
          item.makeup.id,
          {
            encryptedFeedbackNote: envelope,
          },
          jarId,
        );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        push.sendBestEffort(
          rawKey,
          "quest_rejected",
          {
            title: "Make-up sent back",
            body: note ?? item.payload.title,
            url: "/",
          },
          jarId,
        );
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to send make-up task back.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async saveReward(rewardId: string | null, draft: RewardDraftInput): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const household = state.session.household;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const payload = validateRewardPayload({
          title: draft.title,
          description: draft.description,
        });
        const cost = validatePositivePointAmount(draft.cost);
        const targetId = rewardId ?? deps.createId();
        const encryptedPayload = await deps.cipher.encryptJson(
          rawKey,
          rewardPayloadAad(targetId, jarId),
          payload,
        );
        const result =
          rewardId === null
            ? await deps.api.createReward(
                {
                  id: targetId,
                  encryptedPayload,
                  cost,
                  stockRemaining: draft.stockRemaining,
                  cooldownHours: draft.cooldownHours,
                },
                jarId,
              )
            : await deps.api.updateReward(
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
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const shopDto = await deps.api.listShop(
          currentMemberIsAssigner(household.assignerSlot),
          jarId,
        );
        const [rewards, redemptions] = await Promise.all([
          codec.decryptRewards(rawKey, shopDto.rewards, jarId),
          codec.decryptRedemptions(rawKey, shopDto.redemptions, jarId),
        ]);
        if (epoch === requestEpoch && jarId === state.activeJarId) {
          setState({ rewardItems: rewards, redemptionItems: redemptions });
          await persistOfflineCache(jarId);
        }
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to save reward.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async redeemReward(item: DecryptedRewardItem): Promise<boolean> {
      if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      const actorSlot = effectiveActorSlot();
      let payload: Extract<OfflineMutationPayload, { readonly kind: "redeem_reward" }>;
      try {
        const redemptionId = deps.createId();
        const entryId = deps.createId();
        const encryptedSnapshot = await deps.cipher.encryptJson(
          rawKey,
          redemptionAad(redemptionId, "snapshot", jarId),
          item.payload,
        );
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId, jarId),
          { note: item.payload.title },
        );
        payload = {
          kind: "redeem_reward",
          idempotencyKey: deps.createId(),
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
        setState({ errorMessage: errorText(error, "Failed to redeem reward.") });
        return false;
      }

      return executeOptimisticMutation({
        payload,
        summary: formatMutationSummary(payload, profile.currencyName),
        fallbackError: "Failed to redeem reward.",
        sendOnline: () =>
          deps.api.redeemReward(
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
          setState({
            session: { kind: "ready", household: response.household, profile: currentProfile },
          });
          push.sendBestEffort(
            key,
            "reward_redeemed",
            {
              title: "Reward redeemed",
              body: `${payload.rewardSnapshot.title}, -${payload.cost} ${currentProfile.currencyName}`,
              url: "/",
            },
            jarId,
          );
          await syncWorkspaceOrPersistCache(key, response.household.assignerSlot, epoch, jarId);
        },
      });
    },

    async fulfillRedemption(item: DecryptedRedemptionItem, rawNote: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const { note, envelope } = await codec.encryptOptionalNote(
          rawKey,
          redemptionAad(item.redemption.id, "resolved_note", jarId),
          rawNote,
        );
        const response = await deps.api.fulfillRedemption(
          item.redemption.id,
          {
            encryptedResolvedNote: envelope,
            idempotencyKey: deps.createId(),
          },
          jarId,
        );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        push.sendBestEffort(
          rawKey,
          "reward_fulfilled",
          {
            title: "Reward delivered",
            body: note ?? item.snapshot.title,
            url: "/",
          },
          jarId,
        );
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to mark reward delivered.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async refundRedemption(item: DecryptedRedemptionItem, rawNote: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      const epoch = nextEpoch();
      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      beginBusy({ errorMessage: null });
      try {
        const entryId = deps.createId();
        const { note, envelope } = await codec.encryptOptionalNote(
          rawKey,
          redemptionAad(item.redemption.id, "resolved_note", jarId),
          rawNote,
        );
        const activityNote =
          note !== null
            ? `Refund for ${item.snapshot.title}: ${note}`
            : `Refund: ${item.snapshot.title}`;
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId, jarId),
          { note: activityNote },
        );
        const response = await deps.api.refundRedemption(
          item.redemption.id,
          {
            entryId,
            encryptedResolvedNote: envelope,
            encryptedActivityMeta,
            idempotencyKey: deps.createId(),
          },
          jarId,
        );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        await syncWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
          jarId,
        );
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to refund redemption.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    detectTimezone(): string {
      return deps.platform.detectTimezone();
    },

    getPushConfig(): Promise<PushConfigDto> {
      return deps.api.getPushConfig();
    },

    loadDiscreetConfig(): Promise<DiscreetModeConfig> {
      return deps.discreetStore.load();
    },

    async saveDiscreetConfig(config: DiscreetModeConfig): Promise<DiscreetModeConfig> {
      if (!guardNotPreviewing()) {
        throw new DomainError("UNAUTHORIZED_ROLE", PREVIEW_ONLY_NOTICE);
      }
      const validated = validateDiscreetConfig(config);
      await deps.discreetStore.save(validated);
      return validated;
    },

    async getActivePushPreferences(endpoint: string | null): Promise<{
      readonly enabledEvents: readonly NotificationEventType[];
      readonly mutedJarIds: readonly string[];
      readonly quietHours: QuietHoursConfig;
    }> {
      if (endpoint === null) {
        return {
          enabledEvents: SUBSCRIBABLE_NOTIFICATION_EVENTS,
          mutedJarIds: [],
          quietHours: DEFAULT_QUIET_HOURS,
        };
      }
      activePushEndpoint = endpoint;
      const subs = await deps.api.listPushSubscriptions();
      const match = subs.find((s) => s.endpoint === endpoint);
      if (match === undefined) {
        return {
          enabledEvents: SUBSCRIBABLE_NOTIFICATION_EVENTS,
          mutedJarIds: [],
          quietHours: DEFAULT_QUIET_HOURS,
        };
      }
      return {
        enabledEvents: match.enabledEvents,
        mutedJarIds: match.mutedJarIds,
        quietHours: {
          quietStartMinutes: match.quietStartMinutes,
          quietEndMinutes: match.quietEndMinutes,
          timezone: match.timezone,
        },
      };
    },

    async savePushSubscription(input: {
      readonly endpoint: string;
      readonly p256dh: string;
      readonly auth: string;
      readonly enabledEvents: readonly NotificationEventType[];
      readonly mutedJarIds?: readonly string[];
      readonly quietHours?: QuietHoursConfig;
    }): Promise<void> {
      if (!guardNotPreviewing()) {
        return;
      }
      const quietHours = validateQuietHours(input.quietHours ?? DEFAULT_QUIET_HOURS);
      let mutedJarIds = input.mutedJarIds;
      if (mutedJarIds === undefined) {
        const existing = (await deps.api.listPushSubscriptions()).find(
          (s) => s.endpoint === input.endpoint,
        );
        mutedJarIds = existing?.mutedJarIds ?? [];
      }
      activePushEndpoint = input.endpoint;
      await deps.api.savePushSubscription({
        endpoint: input.endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
        enabledEvents: input.enabledEvents,
        mutedJarIds,
        quietStartMinutes: quietHours.quietStartMinutes,
        quietEndMinutes: quietHours.quietEndMinutes,
        timezone: quietHours.timezone,
      });
    },

    async toggleJarPushMute(jarId: string, endpoint?: string): Promise<readonly string[]> {
      if (!guardNotPreviewing()) {
        throw new DomainError("UNAUTHORIZED_ROLE", PREVIEW_ONLY_NOTICE);
      }
      const targetEndpoint = endpoint ?? activePushEndpoint;
      if (targetEndpoint === null) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "Push notifications are not enabled on this device.",
        );
      }
      const subs = await deps.api.listPushSubscriptions();
      const match = subs.find((s) => s.endpoint === targetEndpoint);
      if (match === undefined) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "Push notifications are not enabled on this device.",
        );
      }
      const nextMutedJarIds = match.mutedJarIds.includes(jarId)
        ? match.mutedJarIds.filter((id) => id !== jarId)
        : [...match.mutedJarIds, jarId];
      const saved = await deps.api.savePushSubscription({
        endpoint: match.endpoint,
        p256dh: match.p256dh,
        auth: match.auth,
        enabledEvents: match.enabledEvents,
        mutedJarIds: nextMutedJarIds,
        quietStartMinutes: match.quietStartMinutes,
        quietEndMinutes: match.quietEndMinutes,
        timezone: match.timezone,
      });
      activePushEndpoint = saved.endpoint;
      return saved.mutedJarIds;
    },

    async removePushSubscription(endpoint: string): Promise<void> {
      if (!guardNotPreviewing()) {
        return;
      }
      if (activePushEndpoint === endpoint) {
        activePushEndpoint = null;
      }
      await deps.api.deletePushSubscription(endpoint);
    },

    async sendTestPush(): Promise<PushDispatchResult> {
      if (!guardNotPreviewing()) {
        throw new DomainError("UNAUTHORIZED_ROLE", PREVIEW_ONLY_NOTICE);
      }
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Household is not ready.");
      }
      return push.sendTestPush(currentRawKey, state.session.profile, state.activeJarId);
    },

    selectBuiltInTheme(preference: ThemePreference): void {
      if (!guardNotPreviewing()) {
        return;
      }
      applyBuiltInTheme(preference);
    },

    selectCustomTheme(scope: CustomThemeScope, themeId: string): void {
      if (!guardNotPreviewing()) {
        return;
      }
      const pool = scope === "local" ? state.localCustomThemes : state.sharedCustomThemes;
      const match = pool.find((item) => item.id === themeId);
      if (match === undefined) {
        const themePatch = applyReconciledTheme(
          state.activeThemeSelection,
          state.localCustomThemes,
          state.sharedCustomThemes,
        );
        setState(themePatch);
        return;
      }
      const selection: ActiveThemeSelection = { kind: "custom", scope, themeId };
      const definition = match.payload.definition;
      deps.themeStore.saveSelection(selection);
      deps.themeStore.applyDefinition(definition);
      setState({
        activeThemeSelection: selection,
        resolvedTheme: definition,
        theme: themePreferenceFromSelection(selection, definition),
      });
    },

    async saveCustomTheme(input: SaveCustomThemeInput): Promise<boolean> {
      if (!guardNotPreviewing()) {
        return false;
      }
      setState({ errorMessage: null, savedNotice: null });
      let validated;
      try {
        validated = validateCustomThemePayload(input.payload);
      } catch (error) {
        setState({ errorMessage: errorText(error, "Theme details are invalid.") });
        return false;
      }

      const previousScope = input.previousScope ?? (input.id !== null ? input.scope : undefined);

      if (input.scope === "local") {
        const isMovingFromHousehold = input.id !== null && previousScope === "household";
        if (isMovingFromHousehold) {
          if (state.session?.kind !== "ready" || currentRawKey === null) {
            return false;
          }
          if (state.isOffline || !deps.onlineStatus.isOnline()) {
            setState({
              errorMessage:
                "Moving a household theme to this device requires an internet connection.",
            });
            return false;
          }
        }

        const now = nowFn();
        const targetId = input.id ?? deps.createId();
        const existingLocal = state.localCustomThemes.find((item) => item.id === targetId);
        if (
          existingLocal === undefined &&
          state.localCustomThemes.length >= MAX_LOCAL_CUSTOM_THEMES
        ) {
          setState({
            errorMessage: `This device can store at most ${MAX_LOCAL_CUSTOM_THEMES} local themes.`,
          });
          return false;
        }

        let nextShared = state.sharedCustomThemes;
        let nextSession = state.session;
        const moveJarId = state.activeJarId;

        if (isMovingFromHousehold && state.session?.kind === "ready") {
          if (!guardNotArchived()) {
            return false;
          }
          const movingId = input.id;
          const household = state.session.household;
          const profile = state.session.profile;
          const moveEpoch = nextEpoch();
          beginBusy({ errorMessage: null });
          try {
            const deleted = await deps.api.deleteCustomTheme(movingId, deps.createId(), moveJarId);
            if (moveEpoch !== requestEpoch || moveJarId !== state.activeJarId) {
              return true;
            }
            nextShared = state.sharedCustomThemes.filter((item) => item.id !== movingId);
            nextSession = {
              kind: "ready",
              household: { ...household, version: deleted.version },
              profile,
            };
          } catch (error) {
            if (moveEpoch === requestEpoch) {
              setState({ errorMessage: errorText(error, "Failed to move theme to this device.") });
            }
            return false;
          } finally {
            endBusy();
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
        const nextLocal: readonly SavedCustomTheme[] =
          existingLocal !== undefined
            ? state.localCustomThemes.map((item) => (item.id === targetId ? savedLocal : item))
            : [...state.localCustomThemes, savedLocal];

        const selection: ActiveThemeSelection = {
          kind: "custom",
          scope: "local",
          themeId: targetId,
        };
        deps.themeStore.saveLocalThemes(nextLocal);
        deps.themeStore.saveSelection(selection);
        deps.themeStore.applyDefinition(validated.definition);

        setState({
          session: nextSession,
          localCustomThemes: nextLocal,
          sharedCustomThemes: nextShared,
          activeThemeSelection: selection,
          resolvedTheme: validated.definition,
          theme: themePreferenceFromSelection(selection, validated.definition),
          savedNotice: "Theme saved.",
        });
        await persistOfflineCache(moveJarId);
        return true;
      }

      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Saving a household theme requires an internet connection." });
        return false;
      }

      const jarId = state.activeJarId;
      const rawKey = currentRawKey;
      const household = state.session.household;
      const profile = state.session.profile;
      const isMovingFromLocal = input.id !== null && previousScope === "local";
      const isUpdateOnServer = input.id !== null && !isMovingFromLocal;
      const targetId = isUpdateOnServer ? input.id : deps.createId();

      const epoch = nextEpoch();
      beginBusy({ errorMessage: null });
      try {
        const encryptedPayload = await deps.cipher.encryptJson(
          rawKey,
          themePayloadAad(targetId, jarId),
          validated,
        );
        const result = isUpdateOnServer
          ? await deps.api.updateCustomTheme(
              targetId,
              {
                encryptedPayload,
                idempotencyKey: deps.createId(),
              },
              jarId,
            )
          : await deps.api.createCustomTheme(
              {
                id: targetId,
                encryptedPayload,
                idempotencyKey: deps.createId(),
              },
              jarId,
            );
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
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

        const existsInShared = state.sharedCustomThemes.some((item) => item.id === savedShared.id);
        const nextShared: readonly SavedCustomTheme[] = existsInShared
          ? state.sharedCustomThemes.map((item) =>
              item.id === savedShared.id ? savedShared : item,
            )
          : [...state.sharedCustomThemes, savedShared];

        let nextLocal = state.localCustomThemes;
        if (isMovingFromLocal) {
          const movedLocalId = input.id;
          nextLocal = state.localCustomThemes.filter((item) => item.id !== movedLocalId);
          deps.themeStore.saveLocalThemes(nextLocal);
        }

        const selection: ActiveThemeSelection = {
          kind: "custom",
          scope: "household",
          themeId: savedShared.id,
        };
        deps.themeStore.saveSelection(selection);
        deps.themeStore.applyDefinition(validated.definition);

        setState({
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
        await persistOfflineCache(jarId);
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to save custom theme.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async deleteCustomTheme(scope: CustomThemeScope, themeId: string): Promise<boolean> {
      if (!guardNotPreviewing()) {
        return false;
      }
      setState({ errorMessage: null, savedNotice: null });

      if (scope === "local") {
        const nextLocal = state.localCustomThemes.filter((item) => item.id !== themeId);
        deps.themeStore.saveLocalThemes(nextLocal);
        const themePatch = applyReconciledTheme(
          state.activeThemeSelection,
          nextLocal,
          state.sharedCustomThemes,
        );
        setState({
          localCustomThemes: nextLocal,
          ...themePatch,
        });
        await persistOfflineCache();
        return true;
      }

      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      if (!guardNotArchived()) {
        return false;
      }
      if (state.isOffline || !deps.onlineStatus.isOnline()) {
        setState({ errorMessage: "Deleting a household theme requires an internet connection." });
        return false;
      }

      const jarId = state.activeJarId;
      const household = state.session.household;
      const profile = state.session.profile;
      const epoch = nextEpoch();
      beginBusy({ errorMessage: null });
      try {
        const result = await deps.api.deleteCustomTheme(themeId, deps.createId(), jarId);
        if (epoch !== requestEpoch || jarId !== state.activeJarId) {
          return true;
        }
        const nextShared = state.sharedCustomThemes.filter((item) => item.id !== themeId);
        const themePatch = applyReconciledTheme(
          state.activeThemeSelection,
          state.localCustomThemes,
          nextShared,
        );
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
          sharedCustomThemes: nextShared,
          ...themePatch,
        });
        await persistOfflineCache(jarId);
        return true;
      } catch (error) {
        if (epoch === requestEpoch) {
          setState({ errorMessage: errorText(error, "Failed to delete custom theme.") });
        }
        return false;
      } finally {
        endBusy();
      }
    },

    async enablePin(pin: string, blurOnBackground: boolean): Promise<void> {
      if (!guardNotPreviewing()) {
        return;
      }
      setState({ privacyLockBusy: true, errorMessage: null });
      try {
        const cfg = await deps.privacyLockService.enablePin(pin, blurOnBackground);
        setState({
          privacyLockConfig: cfg,
          savedNotice: "4-digit PIN lock enabled on this device.",
        });
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to enable PIN lock.") });
      } finally {
        setState({ privacyLockBusy: false });
      }
    },

    async disablePin(): Promise<void> {
      if (!guardNotPreviewing()) {
        return;
      }
      setState({ privacyLockBusy: true, errorMessage: null });
      try {
        const cfg = await deps.privacyLockService.disablePin();
        setState({
          privacyLockConfig: cfg,
          isLocked: false,
          lockError: null,
          savedNotice: "PIN lock removed from this device.",
        });
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to disable PIN lock.") });
      } finally {
        setState({ privacyLockBusy: false });
      }
    },

    async setBlurOnBackground(enabled: boolean): Promise<void> {
      if (!guardNotPreviewing()) {
        return;
      }
      setState({ privacyLockBusy: true, errorMessage: null });
      try {
        const cfg = await deps.privacyLockService.setBlurOnBackground(enabled);
        setState({ privacyLockConfig: cfg });
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to update screen blur setting.") });
      } finally {
        setState({ privacyLockBusy: false });
      }
    },

    lockNow(): void {
      setState({ lockError: null, isLocked: true });
    },

    lockOnBackground(): void {
      if (state.privacyLockConfig.pinEnabled || state.privacyLockConfig.blurOnBackground) {
        setState({ lockError: null, isLocked: true });
      }
    },

    async verifyPin(pin: string): Promise<void> {
      setState({ verifyingPin: true, lockError: null });
      try {
        const ok = await deps.privacyLockService.verifyPin(pin);
        if (ok) {
          setState({ isLocked: false });
        } else {
          setState({ lockError: "Incorrect PIN. Try again." });
        }
      } finally {
        setState({ verifyingPin: false });
      }
    },

    dismissBlur(): void {
      if (!state.privacyLockConfig.pinEnabled) {
        setState({ isLocked: false });
      }
    },
  };
}
