import type {
  JarSyncStateDto,
  LiveSyncEvent,
  SyncStateDto,
} from "../../shared/contracts/wire-schemas";
import type {
  ActivityEntry,
  ActivityReaction,
  PointAdjustmentKind,
} from "../../shared/domain/activity/activity-entry";
import type {
  ActiveThemeSelection,
  CustomThemePayload,
  CustomThemeScope,
  PrivacyLockConfig,
  SavedCustomTheme,
  ThemeDefinition,
  ThemePreference,
} from "../../shared/domain/device/device-preferences";
import type {
  HouseholdProfile,
  HouseholdSnapshot,
  RoleSwapBalanceMode,
} from "../../shared/domain/household/household";
import type { AuthenticatedMember, MemberSlot } from "../../shared/domain/household/member-slot";
import type {
  InstanceMember,
  JarMember,
  JarRole,
  JarSnapshot,
  JarSummary,
} from "../../shared/domain/jars/jar";
import type { MakeupPayload, MakeupSnapshot } from "../../shared/domain/makeups/makeup";
import type {
  DiscreetModeConfig,
  NotificationEventType,
  PushSubscriptionRecord,
  QuietHoursConfig,
} from "../../shared/domain/notifications/notification-event";
import type { AadContext, CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import type { QuestPayload, QuestSnapshot } from "../../shared/domain/quests/quest";
import type { RecurrenceSchedule } from "../../shared/domain/quests/recurrence";
import type { RedemptionSnapshot } from "../../shared/domain/rewards/redemption";
import type { RewardPayload, RewardSnapshot } from "../../shared/domain/rewards/reward";
import type { HouseRulePayload, HouseRuleSnapshot } from "../../shared/domain/rules/house-rule";
import type { CustomThemeSnapshot } from "../../shared/domain/themes/custom-theme";

export type { JarSyncStateDto, SyncStateDto };

export interface SyncWorkspaceOptions {
  readonly includeArchivedQuests?: boolean;
  readonly includeClearedMakeups?: boolean;
  readonly includeInactiveRewards?: boolean;
  readonly activityLimit?: number;
}

export interface MemberListDto {
  readonly members: readonly InstanceMember[];
}

export interface MemberMutationDto {
  readonly member: InstanceMember;
}

export interface JarListDto {
  readonly jars: readonly JarSummary[];
}

export interface JarMutationDto {
  readonly jar: JarSnapshot;
}

export interface DeleteJarDto {
  readonly deleted: boolean;
  readonly jarId: string;
}

export interface AddJarMemberDto {
  readonly member: JarMember;
  readonly members: readonly JarMember[];
  readonly version: number;
}

export interface RemoveJarMemberDto {
  readonly removed: boolean;
  readonly members: readonly JarMember[];
  readonly version: number;
}

export interface DecryptedJarSummaryItem {
  readonly jar: JarSnapshot;
  readonly role: JarRole;
  readonly members: readonly JarMember[];
  readonly pendingApprovalsCount: number;
  readonly profile: HouseholdProfile | null;
  readonly needsPairing: boolean;
  readonly fallbackTitle: string;
}

interface CopyFromJarOptions {
  readonly sourceJarId: string;
  readonly copyTasks: boolean;
  readonly copyRules: boolean;
  readonly copyRewards: boolean;
}

export interface CreateNewJarInput {
  readonly earnerMemberId?: string;
  readonly earnerEmail?: string;
  readonly coOrganizerIds?: readonly string[];
  readonly profile: HouseholdProfile;
  readonly copyFrom?: CopyFromJarOptions | null;
}

export type HouseholdStateDto =
  | { readonly initialized: false }
  | { readonly initialized: true; readonly household: HouseholdSnapshot };

export interface ActivityPageDto {
  readonly entries: readonly ActivityEntry[];
  readonly hasMore: boolean;
}

export interface QuestListDto {
  readonly quests: readonly QuestSnapshot[];
}

export interface QuestMutationDto {
  readonly quest: QuestSnapshot;
  readonly version: number;
}

export interface QuestActionResponseDto {
  readonly household: HouseholdSnapshot;
  readonly quest: QuestSnapshot;
  readonly entry: ActivityEntry | null;
}

export interface HouseRuleListDto {
  readonly rules: readonly HouseRuleSnapshot[];
}

export interface HouseRuleMutationDto {
  readonly rule: HouseRuleSnapshot;
  readonly version: number;
}

export interface DeleteHouseRuleDto {
  readonly deleted: boolean;
  readonly version: number;
}

export interface MakeupListDto {
  readonly makeups: readonly MakeupSnapshot[];
}

export interface MakeupMutationDto {
  readonly makeup: MakeupSnapshot;
  readonly version: number;
}

export interface MakeupActionResponseDto {
  readonly household: HouseholdSnapshot;
  readonly makeup: MakeupSnapshot;
  readonly entry: ActivityEntry | null;
}

export interface ShopDto {
  readonly rewards: readonly RewardSnapshot[];
  readonly redemptions: readonly RedemptionSnapshot[];
}

export interface RewardMutationDto {
  readonly reward: RewardSnapshot;
  readonly version: number;
}

export interface RedemptionActionResponseDto {
  readonly household: HouseholdSnapshot;
  readonly reward: RewardSnapshot | null;
  readonly redemption: RedemptionSnapshot;
  readonly entry: ActivityEntry | null;
}

export interface CustomThemeMutationDto {
  readonly theme: CustomThemeSnapshot;
  readonly version: number;
}

export interface DeleteCustomThemeDto {
  readonly deleted: boolean;
  readonly version: number;
}

export interface PushConfigDto {
  readonly vapidPublicKey: string | null;
  readonly configured: boolean;
}

export interface PushDispatchResult {
  readonly sent: number;
  readonly pruned: number;
  readonly skipped: number;
}

export interface SwapRolesResponseDto {
  readonly household: HouseholdSnapshot;
  readonly entries: readonly ActivityEntry[];
}

export interface AdjustPointsResponseDto {
  readonly household: HouseholdSnapshot;
  readonly entry: ActivityEntry;
}

export interface ReverseAdjustmentRequest {
  readonly entryId: string;
  readonly encryptedMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface SetActivityReactionResponseDto {
  readonly entry: ActivityEntry;
  readonly version: number;
}

export interface UndoableAdjustment {
  readonly entryId: string;
  readonly kind: PointAdjustmentKind;
  readonly amount: number;
  readonly note: string | null;
  readonly reversalIdempotencyKey: string;
}

export interface SavePushSubscriptionRequest extends QuietHoursConfig {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly enabledEvents: readonly NotificationEventType[];
  readonly mutedJarIds?: readonly string[];
}

export interface ClientApiPort {
  getDevMemberOverride(): MemberSlot;
  setDevMemberOverride(slot: MemberSlot): void;
  getCurrentMember(): Promise<AuthenticatedMember>;
  listMembers(): Promise<MemberListDto>;
  inviteMember(request: {
    readonly email: string;
    readonly canCreateJars?: boolean;
  }): Promise<MemberMutationDto>;
  updateMemberPermissions(
    memberId: string,
    request: { readonly canCreateJars: boolean },
  ): Promise<MemberMutationDto>;
  revokeMember(memberId: string): Promise<MemberMutationDto>;
  listJars(): Promise<JarListDto>;
  createJar(request: {
    readonly id?: string;
    readonly earnerMemberId?: string;
    readonly earnerEmail?: string;
    readonly coOrganizerIds?: readonly string[];
    readonly keyFingerprint: string;
    readonly encryptedProfile: CipherEnvelope;
    readonly timezone: string;
  }): Promise<JarSummary>;
  archiveJar(jarId: string, archived: boolean): Promise<JarMutationDto>;
  deleteJar(jarId: string): Promise<DeleteJarDto>;
  addJarMember(
    jarId: string,
    request: { readonly memberId?: string; readonly email?: string },
  ): Promise<AddJarMemberDto>;
  removeJarMember(jarId: string, memberId: string): Promise<RemoveJarMemberDto>;
  syncJarWorkspace(jarId: string, options?: SyncWorkspaceOptions): Promise<JarSyncStateDto>;
  syncWorkspace(options?: SyncWorkspaceOptions): Promise<SyncStateDto>;
  initializeHousehold(request: {
    readonly assignerSlot: MemberSlot;
    readonly keyFingerprint: string;
    readonly encryptedProfile: CipherEnvelope;
    readonly timezone: string;
  }): Promise<HouseholdStateDto>;
  updateHouseholdProfile(
    request: {
      readonly encryptedProfile: CipherEnvelope;
      readonly timezone?: string;
    },
    jarId?: string,
  ): Promise<HouseholdStateDto>;
  setPauseMode(paused: boolean, jarId?: string): Promise<HouseholdStateDto>;
  setPinnedReward(rewardId: string | null, jarId?: string): Promise<HouseholdStateDto>;
  swapRoles(
    request: {
      readonly balanceMode: RoleSwapBalanceMode;
      readonly resetEntryId: string;
      readonly swapEntryId: string;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<SwapRolesResponseDto>;
  adjustPoints(
    request: {
      readonly kind: PointAdjustmentKind;
      readonly amount: number;
      readonly entryId: string;
      readonly encryptedMeta: CipherEnvelope | null;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<AdjustPointsResponseDto>;
  reversePointAdjustment(
    targetEntryId: string,
    request: ReverseAdjustmentRequest,
    jarId?: string,
  ): Promise<AdjustPointsResponseDto>;
  setActivityReaction(
    entryId: string,
    reaction: ActivityReaction | null,
    jarId?: string,
  ): Promise<SetActivityReactionResponseDto>;
  listActivity(limit?: number, beforeSeq?: number, jarId?: string): Promise<ActivityPageDto>;
  listQuests(includeArchived?: boolean, jarId?: string): Promise<QuestListDto>;
  createQuest(
    request: {
      readonly id: string;
      readonly encryptedPayload: CipherEnvelope;
      readonly points: number;
      readonly requiresApproval: boolean;
      readonly recurrence: RecurrenceSchedule;
    },
    jarId?: string,
  ): Promise<QuestMutationDto>;
  updateQuest(
    questId: string,
    request: {
      readonly encryptedPayload: CipherEnvelope;
      readonly points: number;
      readonly requiresApproval: boolean;
      readonly recurrence: RecurrenceSchedule;
    },
    jarId?: string,
  ): Promise<QuestMutationDto>;
  archiveQuest(questId: string, jarId?: string): Promise<QuestMutationDto>;
  completeQuest(
    questId: string,
    request: {
      readonly entryId: string;
      readonly submissionId: string;
      readonly encryptedNote: CipherEnvelope | null;
      readonly encryptedActivityMeta: CipherEnvelope | null;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<QuestActionResponseDto>;
  approveQuest(
    questId: string,
    request: {
      readonly entryId: string;
      readonly encryptedApprovalNote?: CipherEnvelope | null;
      readonly encryptedActivityMeta: CipherEnvelope | null;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<QuestActionResponseDto>;
  rejectQuest(
    questId: string,
    request: { readonly encryptedRejectionNote: CipherEnvelope | null },
    jarId?: string,
  ): Promise<QuestActionResponseDto>;
  listHouseRules(jarId?: string): Promise<HouseRuleListDto>;
  createHouseRule(
    request: {
      readonly id: string;
      readonly encryptedPayload: CipherEnvelope;
      readonly defaultBonusPoints: number | null;
      readonly defaultDeductionPoints: number | null;
    },
    jarId?: string,
  ): Promise<HouseRuleMutationDto>;
  updateHouseRule(
    ruleId: string,
    request: {
      readonly encryptedPayload: CipherEnvelope;
      readonly defaultBonusPoints: number | null;
      readonly defaultDeductionPoints: number | null;
    },
    jarId?: string,
  ): Promise<HouseRuleMutationDto>;
  deleteHouseRule(ruleId: string, jarId?: string): Promise<DeleteHouseRuleDto>;
  listMakeups(includeCleared?: boolean, jarId?: string): Promise<MakeupListDto>;
  createMakeup(
    request: {
      readonly id: string;
      readonly ruleId: string | null;
      readonly encryptedPayload: CipherEnvelope;
      readonly pointsRestored: number;
    },
    jarId?: string,
  ): Promise<MakeupMutationDto>;
  submitMakeupDone(
    makeupId: string,
    request: { readonly encryptedNote: CipherEnvelope | null },
    jarId?: string,
  ): Promise<MakeupActionResponseDto>;
  signOffMakeup(
    makeupId: string,
    request: {
      readonly entryId: string;
      readonly encryptedActivityMeta: CipherEnvelope | null;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<MakeupActionResponseDto>;
  sendBackMakeup(
    makeupId: string,
    request: { readonly encryptedFeedbackNote: CipherEnvelope | null },
    jarId?: string,
  ): Promise<MakeupActionResponseDto>;
  listShop(includeInactive?: boolean, jarId?: string): Promise<ShopDto>;
  createReward(
    request: {
      readonly id: string;
      readonly encryptedPayload: CipherEnvelope;
      readonly cost: number;
      readonly stockRemaining: number | null;
      readonly cooldownHours: number | null;
    },
    jarId?: string,
  ): Promise<RewardMutationDto>;
  updateReward(
    rewardId: string,
    request: {
      readonly encryptedPayload: CipherEnvelope;
      readonly cost: number;
      readonly stockRemaining: number | null;
      readonly cooldownHours: number | null;
      readonly active: boolean;
    },
    jarId?: string,
  ): Promise<RewardMutationDto>;
  redeemReward(
    rewardId: string,
    request: {
      readonly redemptionId: string;
      readonly entryId: string;
      readonly encryptedSnapshot: CipherEnvelope;
      readonly encryptedActivityMeta: CipherEnvelope | null;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<RedemptionActionResponseDto>;
  fulfillRedemption(
    redemptionId: string,
    request: {
      readonly encryptedResolvedNote: CipherEnvelope | null;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<RedemptionActionResponseDto>;
  refundRedemption(
    redemptionId: string,
    request: {
      readonly entryId: string;
      readonly encryptedResolvedNote: CipherEnvelope | null;
      readonly encryptedActivityMeta: CipherEnvelope | null;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<RedemptionActionResponseDto>;
  createCustomTheme(
    request: {
      readonly id: string;
      readonly encryptedPayload: CipherEnvelope;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<CustomThemeMutationDto>;
  updateCustomTheme(
    themeId: string,
    request: {
      readonly encryptedPayload: CipherEnvelope;
      readonly idempotencyKey: string;
    },
    jarId?: string,
  ): Promise<CustomThemeMutationDto>;
  deleteCustomTheme(
    themeId: string,
    idempotencyKey: string,
    jarId?: string,
  ): Promise<DeleteCustomThemeDto>;
  getPushConfig(): Promise<PushConfigDto>;
  listPushSubscriptions(): Promise<readonly PushSubscriptionRecord[]>;
  savePushSubscription(request: SavePushSubscriptionRequest): Promise<PushSubscriptionRecord>;
  deletePushSubscription(endpoint: string): Promise<void>;
  notifyPush(
    request: {
      readonly eventId: string;
      readonly eventType: NotificationEventType;
      readonly encryptedEnvelope: CipherEnvelope;
    },
    jarId?: string,
  ): Promise<PushDispatchResult>;
}

export interface CipherPort {
  generateRawKey(): Uint8Array;
  computeFingerprint(rawKey: Uint8Array): Promise<string>;
  encryptJson(rawKey: Uint8Array, aad: AadContext, value: unknown): Promise<CipherEnvelope>;
  decryptJson(rawKey: Uint8Array, aad: AadContext, envelope: CipherEnvelope): Promise<unknown>;
}

export interface KeyStorePort {
  loadKey(scope: string): Promise<Uint8Array | null>;
  saveKey(scope: string, rawKey: Uint8Array): Promise<void>;
  clearKey(scope: string): Promise<void>;
}

export type { LiveSyncEvent };

export interface LiveSyncCallbacks {
  onEvent(event: LiveSyncEvent): void;
  onMembershipRevoked(): void;
  onStatusChange(connected: boolean): void;
  onResume(): void;
}

export interface LiveSyncPort {
  connect(callbacks: LiveSyncCallbacks): () => void;
}

export interface DecryptedActivityItem {
  readonly entry: ActivityEntry;
  readonly note: string | null;
}

export interface DecryptedQuestItem {
  readonly quest: QuestSnapshot;
  readonly payload: QuestPayload;
  readonly pendingNote: string | null;
  readonly lastRejectionNote: string | null;
  readonly lastApprovalNote: string | null;
}

export interface QuestDraftInput {
  readonly title: string;
  readonly description: string;
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly recurrence: RecurrenceSchedule;
}

export interface DecryptedHouseRuleItem {
  readonly rule: HouseRuleSnapshot;
  readonly payload: HouseRulePayload;
}

export interface HouseRuleDraftInput {
  readonly title: string;
  readonly detail: string;
  readonly defaultBonusPoints: number | null;
  readonly defaultDeductionPoints: number | null;
}

export interface DecryptedMakeupItem {
  readonly makeup: MakeupSnapshot;
  readonly payload: MakeupPayload;
  readonly pendingNote: string | null;
  readonly lastFeedbackNote: string | null;
}

export interface MakeupDraftInput {
  readonly ruleId?: string | null;
  readonly title: string;
  readonly detail: string;
  readonly pointsRestored: number;
}

export interface RuleSlipInput {
  readonly amount: number;
  readonly note: string;
  readonly createMakeup: boolean;
  readonly makeupTitle: string;
  readonly makeupDetail: string;
  readonly makeupPointsRestored: number;
}

export interface DecryptedRewardItem {
  readonly reward: RewardSnapshot;
  readonly payload: RewardPayload;
}

export interface DecryptedRedemptionItem {
  readonly redemption: RedemptionSnapshot;
  readonly snapshot: RewardPayload;
  readonly resolvedNote: string | null;
}

export interface RewardDraftInput {
  readonly title: string;
  readonly description: string;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
  readonly active: boolean;
}

export interface SaveCustomThemeInput {
  readonly id: string | null;
  readonly scope: CustomThemeScope;
  readonly previousScope?: CustomThemeScope;
  readonly payload: CustomThemePayload;
}

export interface OfflineWorkspaceSnapshot {
  readonly member: AuthenticatedMember;
  readonly jarId?: string;
  readonly jarSummary?: DecryptedJarSummaryItem;
  readonly jars?: readonly DecryptedJarSummaryItem[];
  readonly household: HouseholdSnapshot;
  readonly profile: HouseholdProfile;
  readonly quests: readonly DecryptedQuestItem[];
  readonly rules?: readonly DecryptedHouseRuleItem[];
  readonly makeups?: readonly DecryptedMakeupItem[];
  readonly rewards: readonly DecryptedRewardItem[];
  readonly redemptions: readonly DecryptedRedemptionItem[];
  readonly activity: readonly DecryptedActivityItem[];
  readonly localCustomThemes?: readonly SavedCustomTheme[];
  readonly sharedCustomThemes?: readonly SavedCustomTheme[];
  readonly cachedAt: number;
}

export interface OfflineCachePort {
  saveLastMember(member: AuthenticatedMember): void;
  loadLastMember(): AuthenticatedMember | null;
  saveActiveJarId(jarId: string): void;
  loadActiveJarId(): string | null;
  save(scope: string, rawKey: Uint8Array, snapshot: OfflineWorkspaceSnapshot): Promise<void>;
  load(scope: string, rawKey: Uint8Array): Promise<OfflineWorkspaceSnapshot | null>;
  clear(scope: string): Promise<void>;
}

export interface OnlineStatusPort {
  isOnline(): boolean;
  subscribe(onChange: (online: boolean) => void): () => void;
}

export interface ThemePreferencesPort {
  load(): ThemePreference;
  save(preference: ThemePreference): void;
  apply(preference: ThemePreference): void;
  loadSelection(): ActiveThemeSelection;
  saveSelection(selection: ActiveThemeSelection): void;
  loadLocalThemes(): readonly SavedCustomTheme[];
  saveLocalThemes(themes: readonly SavedCustomTheme[]): void;
  applyDefinition(definition: ThemeDefinition): void;
}

export interface PrivacyLockPort {
  load(): Promise<PrivacyLockConfig>;
  save(config: PrivacyLockConfig): Promise<void>;
  generateSaltHex(): string;
  hashPin(pin: string, saltHex: string): Promise<string>;
}

export interface DiscreetPreferencesPort {
  load(): Promise<DiscreetModeConfig>;
  save(config: DiscreetModeConfig): Promise<void>;
}

export interface BrowserPushSubscriptionKeys {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export type BrowserNotificationPermission = "default" | "granted" | "denied" | "unsupported";

export interface BrowserPushPort {
  isSupported(): boolean;
  getPermission(): BrowserNotificationPermission;
  registerServiceWorker(): Promise<void>;
  subscribeToUpdates(onUpdateAvailable: () => void): () => void;
  applyUpdate(): Promise<void>;
  getCurrentSubscription(): Promise<BrowserPushSubscriptionKeys | null>;
  subscribe(vapidPublicKey: string): Promise<BrowserPushSubscriptionKeys>;
  unsubscribe(): Promise<string | null>;
}

export interface QrCodeGeneratorPort {
  toDataUrl(payload: string): Promise<string>;
}

export interface QrDecoderPort {
  decodeRgbaFrame(data: Uint8ClampedArray, width: number, height: number): Promise<string | null>;
}

export class ApiHttpError extends Error {
  public readonly status: number;
  public readonly code: string | null;

  public constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.name = "ApiHttpError";
    this.status = status;
    this.code = code;
  }
}

export class ApiResponseParseError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ApiResponseParseError";
  }
}

export function isNetworkError(error: unknown): boolean {
  return !(error instanceof ApiHttpError) && !(error instanceof ApiResponseParseError);
}

export type OfflineMutationPayload =
  | {
      readonly kind: "adjust_points";
      readonly idempotencyKey: string;
      readonly adjustmentKind: PointAdjustmentKind;
      readonly amount: number;
      readonly entryId: string;
      readonly encryptedMeta: CipherEnvelope | null;
      readonly note: string | null;
      readonly actorSlot: MemberSlot;
    }
  | {
      readonly kind: "complete_quest";
      readonly idempotencyKey: string;
      readonly questId: string;
      readonly questTitle: string;
      readonly points: number;
      readonly requiresApproval: boolean;
      readonly entryId: string;
      readonly submissionId: string;
      readonly encryptedNote: CipherEnvelope | null;
      readonly encryptedActivityMeta: CipherEnvelope | null;
      readonly pendingNote: string | null;
      readonly activityNote: string;
      readonly actorSlot: MemberSlot;
    }
  | {
      readonly kind: "approve_quest";
      readonly idempotencyKey: string;
      readonly questId: string;
      readonly questTitle: string;
      readonly points: number;
      readonly entryId: string;
      readonly encryptedApprovalNote: CipherEnvelope | null;
      readonly encryptedActivityMeta: CipherEnvelope | null;
      readonly approvalNote: string | null;
      readonly activityNote: string;
      readonly actorSlot: MemberSlot;
    }
  | {
      readonly kind: "redeem_reward";
      readonly idempotencyKey: string;
      readonly rewardId: string;
      readonly cost: number;
      readonly redemptionId: string;
      readonly entryId: string;
      readonly encryptedSnapshot: CipherEnvelope;
      readonly encryptedActivityMeta: CipherEnvelope | null;
      readonly rewardSnapshot: RewardPayload;
      readonly actorSlot: MemberSlot;
    };

type OfflineMutationStatus = "pending" | "failed";

export interface QueuedOfflineMutation {
  readonly id: string;
  readonly createdAt: number;
  readonly summary: string;
  readonly payload: OfflineMutationPayload;
  readonly status: OfflineMutationStatus;
  readonly errorMessage: string | null;
}

export interface SyncConflictItem {
  readonly id: string;
  readonly summary: string;
  readonly errorMessage: string;
  readonly createdAt: number;
}

export interface OfflineQueuePort {
  load(scope: string, rawKey: Uint8Array): Promise<readonly QueuedOfflineMutation[]>;
  save(scope: string, rawKey: Uint8Array, items: readonly QueuedOfflineMutation[]): Promise<void>;
  clear(scope: string): Promise<void>;
}

export interface CacheMaintenancePort {
  clearAppCachesAndReload(scope: string): Promise<void>;
}

export interface PlatformInfoPort {
  isIosNonStandalone(): boolean;
  detectTimezone(): string;
  getAppVersion(): string;
}
