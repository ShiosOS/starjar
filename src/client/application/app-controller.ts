import {
  computeWeeklyRecap,
  type WeeklyRecapSummary,
} from "../../shared/domain/activity/weekly-recap";
import {
  DEFAULT_PRIVACY_LOCK_CONFIG,
  resolveActiveTheme,
  resolveBuiltInThemeDefinition,
  themePreferenceFromSelection,
  type ActiveThemeSelection,
  type CustomThemeScope,
  type SavedCustomTheme,
  type ThemePreference,
} from "../../shared/domain/device/device-preferences";
import {
  DEFAULT_HOUSEHOLD_PROFILE,
  validateHouseholdProfile,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../shared/domain/household/household";
import type { AuthenticatedMember, MemberSlot } from "../../shared/domain/household/member-slot";
import {
  actorSlotForJarRole,
  isJarOrganizerRole,
  PRIMARY_JAR_ID,
  type InstanceMember,
  type JarSummary,
} from "../../shared/domain/jars/jar";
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
import { DomainError } from "../../shared/domain/shared/errors";
import type { JarSyncStateDto } from "../../shared/contracts/wire-schemas";
import {
  ApiHttpError,
  isNetworkError,
  type DecryptedActivityItem,
  type DecryptedHouseRuleItem,
  type DecryptedJarSummaryItem,
  type DecryptedQuestItem,
  type DecryptedRedemptionItem,
  type DecryptedRewardItem,
  type LiveSyncEvent,
  type PushConfigDto,
  type PushDispatchResult,
  type QueuedOfflineMutation,
  type SyncConflictItem,
} from "./ports";
import {
  applyOptimisticMutation,
  applyPendingMutations,
  type OptimisticWorkspaceState,
} from "./optimistic-mutations";
import { createPushDispatcher } from "./push-dispatcher";
import { createWorkspaceCodec, profileAad } from "./workspace-codec";
import {
  errorText,
  jarDataScopeFor,
  jarKeyScopeFor,
  type AppController,
  type AppControllerDeps,
  type AppStateSnapshot,
  type ControllerRuntime,
  type OptimisticMutationOptions,
  type OptimisticRollbackSnapshot,
  type SessionView,
} from "./controller-types";
import { createJarAdminActions } from "./jar-admin-actions";
import { dispatchQueuedPayload, replayQueuedMutations } from "./offline-queue-runner";
import { buildHouseholdExportJson } from "./workspace-export";
import { createWorkspaceMutations } from "./workspace-mutations";

const DEFAULT_ACTIVITY_LIMIT = 30;
const DEFAULT_QUIET_HOURS: QuietHoursConfig = {
  quietStartMinutes: null,
  quietEndMinutes: null,
  timezone: null,
};

const EMPTY_COLLECTIONS: Pick<
  AppStateSnapshot,
  | "activityItems"
  | "activityHasMore"
  | "questItems"
  | "ruleItems"
  | "rewardItems"
  | "redemptionItems"
  | "sharedCustomThemes"
> = {
  activityItems: [],
  activityHasMore: false,
  questItems: [],
  ruleItems: [],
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
  redemptions: readonly DecryptedRedemptionItem[],
): number {
  const pendingQuests = quests.filter((item) => item.quest.status === "pending_approval").length;
  const pendingRedemptions = redemptions.filter(
    (item) => item.redemption.status === "pending",
  ).length;
  return pendingQuests + pendingRedemptions;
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
  let activePushEndpoint: string | null = null;
  let activeLoadCount = 0;
  let activeCollectionSyncCount = 0;
  let activeActivityLoadCount = 0;
  let activeBusyCount = 0;
  let balanceChangeNonce = 0;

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
    balanceChange: null,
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
    if (state.activeJarId !== next.activeJarId || next.session?.kind !== "ready") {
      next = {
        ...next,
        balanceChange: null,
      };
    } else if (
      state.session?.kind === "ready" &&
      state.session.household.balance !== next.session.household.balance
    ) {
      balanceChangeNonce += 1;
      const delta = next.session.household.balance - state.session.household.balance;
      next = {
        ...next,
        balanceChange: {
          nonce: balanceChangeNonce,
          direction: delta > 0 ? "up" : "down",
          delta,
        },
      };
    }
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
        patch.redemptionItems !== undefined)
    ) {
      const readySession = next.session;
      const pendingApprovalsCount = countPendingApprovals(next.questItems, next.redemptionItems);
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

  function legacyPrimaryKeyScopeFor(member: AuthenticatedMember): string {
    return member.devMode ? `dev:${member.slot}` : "household-key";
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

  async function replayOfflineQueue(
    member: AuthenticatedMember,
    jarId: string,
    rawKey: Uint8Array,
    epoch: number,
  ): Promise<boolean> {
    if (isReplaying) {
      return false;
    }
    isReplaying = true;
    try {
      return await replayQueuedMutations({
        member,
        jarId,
        rawKey,
        epoch,
        getRequestEpoch: () => requestEpoch,
        offlineQueue: deps.offlineQueue,
        onlineStatus: deps.onlineStatus,
        setQueueState,
        persistQueue,
        setReplaying: (replaying) => {
          setState({ replayingQueue: replaying });
        },
        dispatchPayload: (targetJarId, payload) =>
          dispatchQueuedPayload(deps.api, targetJarId, payload),
      });
    } finally {
      isReplaying = false;
    }
  }

  async function executeOptimisticMutation<TResponse>(
    options: OptimisticMutationOptions<TResponse>,
  ): Promise<boolean> {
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
    syncDto: JarSyncStateDto,
    includeInactiveRewards: boolean,
    jarId: string,
  ): Promise<{
    readonly questItems: readonly DecryptedQuestItem[];
    readonly ruleItems: readonly DecryptedHouseRuleItem[];
    readonly rewardItems: readonly DecryptedRewardItem[];
    readonly redemptionItems: readonly DecryptedRedemptionItem[];
    readonly activityItems: readonly DecryptedActivityItem[];
    readonly sharedCustomThemes: readonly SavedCustomTheme[];
    readonly activityHasMore: boolean;
  }> {
    const visibleRewards = includeInactiveRewards
      ? syncDto.rewards
      : syncDto.rewards.filter((reward) => reward.active);
    const [questItems, ruleItems, rewardItems, redemptionItems, activityItems, sharedCustomThemes] =
      await Promise.all([
        codec.decryptQuests(rawKey, syncDto.quests, jarId),
        codec.decryptHouseRules(rawKey, syncDto.rules, jarId),
        codec.decryptRewards(rawKey, visibleRewards, jarId),
        codec.decryptRedemptions(rawKey, syncDto.redemptions, jarId),
        codec.decryptActivityEntries(rawKey, syncDto.activity.entries, jarId),
        codec.decryptCustomThemes(rawKey, syncDto.themes, jarId),
      ]);
    return {
      questItems,
      ruleItems,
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
    readonly syncDto: JarSyncStateDto;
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

    let effectiveSyncDto: JarSyncStateDto = options.syncDto;
    let wentOffline = false;
    if (queued.some((item) => item.status === "pending")) {
      wentOffline = await replayOfflineQueue(member, jarId, matchedKey, epoch);
      if (epoch !== requestEpoch) {
        return;
      }
      if (!wentOffline) {
        try {
          effectiveSyncDto = await deps.api.syncJarWorkspace(jarId, {
            includeInactiveRewards: true,
            activityLimit: DEFAULT_ACTIVITY_LIMIT,
          });
          if (epoch !== requestEpoch) {
            return;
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
    },
  ): Promise<void> {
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
    beginCollectionSync();
    try {
      const syncDto = await deps.api.syncJarWorkspace(jarId, {
        includeInactiveRewards,
        activityLimit: DEFAULT_ACTIVITY_LIMIT,
      });
      if (epoch !== requestEpoch || jarId !== state.activeJarId) {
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

  const runtime: ControllerRuntime = {
    deps,
    nowFn,
    codec,
    push,
    getState: () => state,
    setState,
    getRawKey: () => currentRawKey,
    getRequestEpoch: () => requestEpoch,
    nextEpoch,
    beginBusy,
    endBusy,
    beginActivityLoad,
    endActivityLoad,
    guardNotPreviewing,
    guardNotArchived,
    effectiveActorSlot,
    currentMemberIsAssigner,
    loadJarKey,
    clearJarKey,
    persistOfflineCache,
    resolveAndApplySync,
    syncWorkspaceOrPersistCache,
    syncWorkspaceData,
    refreshJarsList,
    executeOptimisticMutation,
    applyReconciledTheme,
  };
  const jarAdminActions = createJarAdminActions(runtime);
  const workspaceMutations = createWorkspaceMutations(runtime);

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
      return buildHouseholdExportJson(state, nowFn());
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

    ...jarAdminActions,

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

    ...workspaceMutations,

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
