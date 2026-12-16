import type { WeeklyRecapSummary } from "../../shared/domain/activity/weekly-recap";
import type {
  PointAdjustmentKind,
  ActivityReaction,
} from "../../shared/domain/activity/activity-entry";
import type {
  ActiveThemeSelection,
  CustomThemeScope,
  PrivacyLockConfig,
  SavedCustomTheme,
  ThemeDefinition,
  ThemePreference,
} from "../../shared/domain/device/device-preferences";
import type {
  HouseholdProfile,
  HouseholdSnapshot,
  QuickNotePreset,
  RoleSwapBalanceMode,
} from "../../shared/domain/household/household";
import type { AuthenticatedMember, MemberSlot } from "../../shared/domain/household/member-slot";
import type { InstanceMember } from "../../shared/domain/jars/jar";
import type {
  DiscreetModeConfig,
  NotificationEventType,
  QuietHoursConfig,
} from "../../shared/domain/notifications/notification-event";
import type { createPushDispatcher } from "./push-dispatcher";
import type {
  CacheMaintenancePort,
  CipherPort,
  ClientApiPort,
  CreateNewJarInput,
  DecryptedActivityItem,
  DecryptedHouseRuleItem,
  DecryptedJarSummaryItem,
  DecryptedQuestItem,
  DecryptedRedemptionItem,
  DecryptedRewardItem,
  DiscreetPreferencesPort,
  HouseRuleDraftInput,
  KeyStorePort,
  LiveSyncPort,
  OfflineCachePort,
  OfflineMutationPayload,
  OfflineQueuePort,
  OnlineStatusPort,
  PlatformInfoPort,
  PushConfigDto,
  PushDispatchResult,
  QrCodeGeneratorPort,
  QuestDraftInput,
  RewardDraftInput,
  RuleSlipInput,
  SaveCustomThemeInput,
  SyncConflictItem,
  ThemePreferencesPort,
  UndoableAdjustment,
} from "./ports";
import type { PrivacyLockService } from "./privacy-lock-service";
import type { createWorkspaceCodec } from "./workspace-codec";

export type SessionView =
  | { readonly kind: "uninitialized" }
  | { readonly kind: "no_jars" }
  | { readonly kind: "needs_pairing"; readonly household: HouseholdSnapshot }
  | {
      readonly kind: "ready";
      readonly household: HouseholdSnapshot;
      readonly profile: HouseholdProfile;
    };

export interface BalanceChangeMotion {
  readonly nonce: number;
  readonly direction: "up" | "down";
  readonly delta: number;
}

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
  readonly balanceChange: BalanceChangeMotion | null;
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

export interface OptimisticRollbackSnapshot {
  readonly session: SessionView;
  readonly questItems: readonly DecryptedQuestItem[];
  readonly rewardItems: readonly DecryptedRewardItem[];
  readonly redemptionItems: readonly DecryptedRedemptionItem[];
  readonly activityItems: readonly DecryptedActivityItem[];
}

export interface OptimisticMutationOptions<TResponse> {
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
}

export interface ControllerRuntime {
  readonly deps: AppControllerDeps;
  readonly nowFn: () => number;
  readonly codec: ReturnType<typeof createWorkspaceCodec>;
  readonly push: ReturnType<typeof createPushDispatcher>;
  getState(): AppStateSnapshot;
  setState(patch: Partial<AppStateSnapshot>): void;
  getRawKey(): Uint8Array | null;
  getRequestEpoch(): number;
  nextEpoch(): number;
  beginBusy(patch?: Partial<AppStateSnapshot>): void;
  endBusy(): void;
  beginActivityLoad(): void;
  endActivityLoad(): void;
  guardNotPreviewing(): boolean;
  guardNotArchived(): boolean;
  effectiveActorSlot(): MemberSlot;
  currentMemberIsAssigner(assignerSlot: MemberSlot): boolean;
  loadJarKey(member: AuthenticatedMember, jarId: string): Promise<Uint8Array | null>;
  clearJarKey(member: AuthenticatedMember, jarId: string): Promise<void>;
  persistOfflineCache(expectedJarId?: string): Promise<void>;
  resolveAndApplySync(
    member: AuthenticatedMember,
    epoch: number,
    options: {
      readonly clearCollectionsWhenNotReady: boolean;
      readonly preferredJarId?: string;
    },
  ): Promise<void>;
  syncWorkspaceOrPersistCache(
    rawKey: Uint8Array,
    assignerSlot: MemberSlot,
    epoch: number,
    jarId?: string,
  ): Promise<void>;
  syncWorkspaceData(
    rawKey: Uint8Array,
    includeInactiveRewards: boolean,
    epoch: number,
    jarId?: string,
  ): Promise<boolean>;
  refreshJarsList(
    member: AuthenticatedMember,
    membersDirectory?: readonly InstanceMember[],
  ): Promise<readonly DecryptedJarSummaryItem[]>;
  executeOptimisticMutation<TResponse>(
    options: OptimisticMutationOptions<TResponse>,
  ): Promise<boolean>;
  applyReconciledTheme(
    selection: ActiveThemeSelection,
    localThemes: readonly SavedCustomTheme[],
    sharedThemes: readonly SavedCustomTheme[],
  ): Pick<AppStateSnapshot, "activeThemeSelection" | "resolvedTheme" | "theme">;
}

export function jarKeyScopeFor(member: AuthenticatedMember, jarId: string): string {
  if (member.devMode) {
    const id = member.memberId ?? member.slot;
    return `dev:${id}:jar:${jarId}`;
  }
  return `jar:${jarId}`;
}

export function jarDataScopeFor(member: AuthenticatedMember, jarId: string): string {
  const id = member.memberId ?? member.slot;
  return member.devMode ? `dev:${id}:jar:${jarId}` : `member:${id}:jar:${jarId}`;
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
