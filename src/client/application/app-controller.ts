import {
  validateOptionalNote,
  validatePositivePointAmount,
  type ActivityEntry,
  type PointAdjustmentKind,
} from "../../shared/domain/activity/activity-entry";
import {
  DEFAULT_PRIVACY_LOCK_CONFIG,
  type PrivacyLockConfig,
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
  validateMakeupPayload,
  validatePointsRestored,
  type MakeupPayload,
  type MakeupSnapshot,
} from "../../shared/domain/makeups/makeup";
import {
  SUBSCRIBABLE_NOTIFICATION_EVENTS,
  validateDiscreetConfig,
  type DecryptedPushContent,
  type DiscreetModeConfig,
  type NotificationEventType,
} from "../../shared/domain/notifications/notification-event";
import type { AadContext, CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import {
  encodeRecoveryKey,
  formatQrPayload,
  parseQrPayload,
} from "../../shared/domain/privacy/recovery-key";
import {
  validateQuestPayload,
  type QuestPayload,
  type QuestSnapshot,
} from "../../shared/domain/quests/quest";
import { validateRecurrenceSchedule } from "../../shared/domain/quests/recurrence";
import type { RedemptionSnapshot } from "../../shared/domain/rewards/redemption";
import {
  validateRewardPayload,
  type RewardPayload,
  type RewardSnapshot,
} from "../../shared/domain/rewards/reward";
import {
  validateHouseRulePayload,
  type HouseRulePayload,
  type HouseRuleSnapshot,
} from "../../shared/domain/rules/house-rule";
import { DomainError } from "../../shared/domain/shared/errors";
import type {
  CipherPort,
  ClientApiPort,
  DecryptedActivityItem,
  DecryptedHouseRuleItem,
  DecryptedMakeupItem,
  DecryptedQuestItem,
  DecryptedRedemptionItem,
  DecryptedRewardItem,
  DiscreetPreferencesPort,
  HouseRuleDraftInput,
  KeyStorePort,
  LiveSyncPort,
  MakeupDraftInput,
  OfflineCachePort,
  OnlineStatusPort,
  PlatformInfoPort,
  PushConfigDto,
  PushDispatchResult,
  QrCodeGeneratorPort,
  QuestDraftInput,
  RewardDraftInput,
  RuleSlipInput,
  ThemePreferencesPort,
} from "./ports";
import type { PrivacyLockService } from "./privacy-lock-service";

const PROFILE_AAD: AadContext = {
  entity: "household",
  id: "primary",
  field: "profile",
};

type SessionView =
  | { readonly kind: "uninitialized" }
  | { readonly kind: "needs_pairing"; readonly household: HouseholdSnapshot }
  | {
      readonly kind: "ready";
      readonly household: HouseholdSnapshot;
      readonly profile: HouseholdProfile;
    };

export interface AppStateSnapshot {
  readonly member: AuthenticatedMember | null;
  readonly session: SessionView | null;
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
  readonly theme: ThemePreference;
  readonly privacyLockConfig: PrivacyLockConfig;
  readonly privacyLockBusy: boolean;
  readonly isLocked: boolean;
  readonly verifyingPin: boolean;
  readonly lockError: string | null;
  readonly loading: boolean;
  readonly busy: boolean;
  readonly errorMessage: string | null;
  readonly savedNotice: string | null;
  readonly justInitialized: boolean;
  readonly showIosInstallGuide: boolean;
}

export interface AppController {
  getState(): AppStateSnapshot;
  subscribe(listener: (state: AppStateSnapshot) => void): () => void;
  start(): Promise<void>;
  dispose(): void;
  clearError(): void;
  getRecoveryKey(): string | null;
  generatePairingQr(): Promise<string | null>;
  exportHouseholdJson(): string | null;
  switchDevMember(slot: MemberSlot): Promise<void>;
  initializeHousehold(assignerSlot: MemberSlot, profile?: HouseholdProfile): Promise<boolean>;
  pairWithKeyInput(rawInput: string): Promise<boolean>;
  updateProfile(profile: HouseholdProfile): Promise<boolean>;
  saveQuickNotes(presets: readonly QuickNotePreset[]): Promise<boolean>;
  adjustPoints(input: {
    readonly kind: PointAdjustmentKind;
    readonly amount: number;
    readonly note: string;
  }): Promise<boolean>;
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
  getPushConfig(): Promise<PushConfigDto>;
  loadDiscreetConfig(): Promise<DiscreetModeConfig>;
  saveDiscreetConfig(config: DiscreetModeConfig): Promise<DiscreetModeConfig>;
  getActivePushEvents(endpoint: string | null): Promise<readonly NotificationEventType[]>;
  savePushSubscription(input: {
    readonly endpoint: string;
    readonly p256dh: string;
    readonly auth: string;
    readonly enabledEvents: readonly NotificationEventType[];
  }): Promise<void>;
  removePushSubscription(endpoint: string): Promise<void>;
  sendTestPush(): Promise<PushDispatchResult>;
  updateTheme(preference: ThemePreference): void;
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
  readonly onlineStatus: OnlineStatusPort;
  readonly themeStore: ThemePreferencesPort;
  readonly privacyLockService: PrivacyLockService;
  readonly discreetStore: DiscreetPreferencesPort;
  readonly qrGenerator: QrCodeGeneratorPort;
  readonly platform: PlatformInfoPort;
  readonly createId: () => string;
  readonly now?: () => number;
}

function keyScopeFor(member: AuthenticatedMember): string {
  return member.devMode ? `dev:${member.slot}` : "household-key";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function parseRawQuickNotes(raw: unknown): readonly QuickNotePreset[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const presets: QuickNotePreset[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      continue;
    }
    const id = item["id"];
    const kind = item["kind"];
    const amount = item["amount"];
    const label = item["label"];
    if (
      typeof id === "string" &&
      (kind === "bonus" || kind === "deduction") &&
      typeof amount === "number" &&
      typeof label === "string"
    ) {
      presets.push({ id, kind, amount, label });
    }
  }
  return validateQuickNotePresets(presets);
}

function parseDecryptedProfile(raw: unknown): HouseholdProfile {
  if (!isRecord(raw)) {
    throw new DomainError("INVALID_INPUT", "Decrypted household profile has an invalid shape.");
  }
  const memberAName = raw["memberAName"];
  const memberBName = raw["memberBName"];
  const assignerRoleLabel = raw["assignerRoleLabel"];
  const earnerRoleLabel = raw["earnerRoleLabel"];
  const currencyName = raw["currencyName"];
  const currencyEmoji = raw["currencyEmoji"];
  if (
    typeof memberAName !== "string" ||
    typeof memberBName !== "string" ||
    typeof assignerRoleLabel !== "string" ||
    typeof earnerRoleLabel !== "string" ||
    typeof currencyName !== "string" ||
    typeof currencyEmoji !== "string"
  ) {
    throw new DomainError("INVALID_INPUT", "Decrypted household profile is missing fields.");
  }
  const quickNotes = parseRawQuickNotes(raw["quickNotes"]);
  return validateHouseholdProfile({
    memberAName,
    memberBName,
    assignerRoleLabel,
    earnerRoleLabel,
    currencyName,
    currencyEmoji,
    ...(quickNotes !== undefined ? { quickNotes } : {}),
  });
}

function extractOptionalNote(raw: unknown): string | null {
  if (!isRecord(raw)) {
    return null;
  }
  const value = raw["note"];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function parseQuestPayload(raw: unknown): QuestPayload {
  if (!isRecord(raw)) {
    return { title: "Encrypted Quest", description: "" };
  }
  const title = raw["title"];
  const description = raw["description"];
  if (typeof title !== "string" || title.trim().length === 0) {
    return { title: "Encrypted Quest", description: "" };
  }
  return {
    title,
    description: typeof description === "string" ? description : "",
  };
}

function parseRewardPayload(raw: unknown): RewardPayload {
  if (!isRecord(raw)) {
    return { title: "Encrypted Reward", description: "" };
  }
  const title = raw["title"];
  const description = raw["description"];
  if (typeof title !== "string" || title.trim().length === 0) {
    return { title: "Encrypted Reward", description: "" };
  }
  return {
    title,
    description: typeof description === "string" ? description : "",
  };
}

function activityMetaAad(entryId: string): AadContext {
  return { entity: "activity", id: entryId, field: "meta" };
}

function questPayloadAad(questId: string): AadContext {
  return { entity: "quest", id: questId, field: "payload" };
}

function questNoteAad(
  questId: string,
  field: "pending_note" | "rejection_note" | "approval_note",
): AadContext {
  return { entity: "quest", id: questId, field };
}

function rewardPayloadAad(rewardId: string): AadContext {
  return { entity: "reward", id: rewardId, field: "payload" };
}

function parseHouseRulePayload(raw: unknown): HouseRulePayload {
  if (!isRecord(raw)) {
    return { title: "Encrypted Rule", detail: "" };
  }
  const title = raw["title"];
  const detail = raw["detail"];
  if (typeof title !== "string" || title.trim().length === 0) {
    return { title: "Encrypted Rule", detail: "" };
  }
  return {
    title,
    detail: typeof detail === "string" ? detail : "",
  };
}

function parseMakeupPayload(raw: unknown): MakeupPayload {
  if (!isRecord(raw)) {
    return { title: "Encrypted Make-Up", detail: "" };
  }
  const title = raw["title"];
  const detail = raw["detail"];
  if (typeof title !== "string" || title.trim().length === 0) {
    return { title: "Encrypted Make-Up", detail: "" };
  }
  return {
    title,
    detail: typeof detail === "string" ? detail : "",
  };
}

function rulePayloadAad(ruleId: string): AadContext {
  return { entity: "rule", id: ruleId, field: "payload" };
}

function makeupPayloadAad(makeupId: string): AadContext {
  return { entity: "makeup", id: makeupId, field: "payload" };
}

function makeupNoteAad(makeupId: string, field: "pending_note" | "feedback_note"): AadContext {
  return { entity: "makeup", id: makeupId, field };
}

function redemptionAad(redemptionId: string, field: "snapshot" | "resolved_note"): AadContext {
  return { entity: "redemption", id: redemptionId, field };
}

function pushPayloadAad(eventId: string): AadContext {
  return { entity: "push", id: eventId, field: "payload" };
}

export function createAppController(deps: AppControllerDeps): AppController {
  const nowFn = deps.now ?? (() => Date.now());
  const listeners = new Set<(state: AppStateSnapshot) => void>();

  let currentRawKey: Uint8Array | null = null;
  let requestEpoch = 0;
  let disconnectLiveSync: (() => void) | null = null;
  let unsubscribeOnline: (() => void) | null = null;

  let state: AppStateSnapshot = {
    member: null,
    session: null,
    activityItems: [],
    activityHasMore: false,
    loadingActivity: false,
    questItems: [],
    loadingQuests: false,
    ruleItems: [],
    loadingRules: false,
    makeupItems: [],
    loadingMakeups: false,
    rewardItems: [],
    redemptionItems: [],
    loadingShop: false,
    liveConnected: false,
    isOffline: !deps.onlineStatus.isOnline(),
    cachedAt: null,
    theme: deps.themeStore.load(),
    privacyLockConfig: DEFAULT_PRIVACY_LOCK_CONFIG,
    privacyLockBusy: false,
    isLocked: false,
    verifyingPin: false,
    lockError: null,
    loading: true,
    busy: false,
    errorMessage: null,
    savedNotice: null,
    justInitialized: false,
    showIosInstallGuide: deps.platform.isIosNonStandalone(),
  };

  function setState(patch: Partial<AppStateSnapshot>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  }

  function nextEpoch(): number {
    requestEpoch += 1;
    return requestEpoch;
  }

  function currentMemberIsAssigner(assignerSlot: MemberSlot): boolean {
    return state.member !== null && state.member.slot === assignerSlot;
  }

  async function decryptActivityEntries(
    rawKey: Uint8Array,
    entries: readonly ActivityEntry[],
  ): Promise<readonly DecryptedActivityItem[]> {
    const items: DecryptedActivityItem[] = [];
    for (const entry of entries) {
      if (entry.encryptedMeta === null) {
        items.push({ entry, note: null });
        continue;
      }
      try {
        const decrypted = await deps.cipher.decryptJson(
          rawKey,
          activityMetaAad(entry.id),
          entry.encryptedMeta,
        );
        items.push({ entry, note: extractOptionalNote(decrypted) });
      } catch (_error) {
        items.push({ entry, note: null });
      }
    }
    return items;
  }

  async function decryptQuests(
    rawKey: Uint8Array,
    quests: readonly QuestSnapshot[],
  ): Promise<readonly DecryptedQuestItem[]> {
    const items: DecryptedQuestItem[] = [];
    for (const quest of quests) {
      let payload: QuestPayload;
      try {
        payload = parseQuestPayload(
          await deps.cipher.decryptJson(rawKey, questPayloadAad(quest.id), quest.encryptedPayload),
        );
      } catch (_error) {
        payload = { title: "Encrypted Quest", description: "" };
      }

      let pendingNote: string | null = null;
      if (quest.pendingNoteEnc !== null) {
        try {
          pendingNote = extractOptionalNote(
            await deps.cipher.decryptJson(
              rawKey,
              questNoteAad(quest.id, "pending_note"),
              quest.pendingNoteEnc,
            ),
          );
        } catch (_error) {
          pendingNote = null;
        }
      }

      let lastRejectionNote: string | null = null;
      if (quest.lastRejectionNoteEnc !== null) {
        try {
          lastRejectionNote = extractOptionalNote(
            await deps.cipher.decryptJson(
              rawKey,
              questNoteAad(quest.id, "rejection_note"),
              quest.lastRejectionNoteEnc,
            ),
          );
        } catch (_error) {
          lastRejectionNote = null;
        }
      }

      let lastApprovalNote: string | null = null;
      if (quest.lastApprovalNoteEnc !== null) {
        try {
          lastApprovalNote = extractOptionalNote(
            await deps.cipher.decryptJson(
              rawKey,
              questNoteAad(quest.id, "approval_note"),
              quest.lastApprovalNoteEnc,
            ),
          );
        } catch (_error) {
          lastApprovalNote = null;
        }
      }

      items.push({ quest, payload, pendingNote, lastRejectionNote, lastApprovalNote });
    }
    return items;
  }

  async function decryptRewards(
    rawKey: Uint8Array,
    rewards: readonly RewardSnapshot[],
  ): Promise<readonly DecryptedRewardItem[]> {
    const items: DecryptedRewardItem[] = [];
    for (const reward of rewards) {
      let payload: RewardPayload;
      try {
        payload = parseRewardPayload(
          await deps.cipher.decryptJson(
            rawKey,
            rewardPayloadAad(reward.id),
            reward.encryptedPayload,
          ),
        );
      } catch (_error) {
        payload = { title: "Encrypted Reward", description: "" };
      }
      items.push({ reward, payload });
    }
    return items;
  }

  async function decryptRedemptions(
    rawKey: Uint8Array,
    redemptions: readonly RedemptionSnapshot[],
  ): Promise<readonly DecryptedRedemptionItem[]> {
    const items: DecryptedRedemptionItem[] = [];
    for (const redemption of redemptions) {
      let snapshot: RewardPayload;
      try {
        snapshot = parseRewardPayload(
          await deps.cipher.decryptJson(
            rawKey,
            redemptionAad(redemption.id, "snapshot"),
            redemption.encryptedSnapshot,
          ),
        );
      } catch (_error) {
        snapshot = { title: "Encrypted Reward", description: "" };
      }

      let resolvedNote: string | null = null;
      if (redemption.resolvedNoteEnc !== null) {
        try {
          resolvedNote = extractOptionalNote(
            await deps.cipher.decryptJson(
              rawKey,
              redemptionAad(redemption.id, "resolved_note"),
              redemption.resolvedNoteEnc,
            ),
          );
        } catch (_error) {
          resolvedNote = null;
        }
      }

      items.push({ redemption, snapshot, resolvedNote });
    }
    return items;
  }

  async function decryptHouseRules(
    rawKey: Uint8Array,
    rules: readonly HouseRuleSnapshot[],
  ): Promise<readonly DecryptedHouseRuleItem[]> {
    const items: DecryptedHouseRuleItem[] = [];
    for (const rule of rules) {
      let payload: HouseRulePayload;
      try {
        payload = parseHouseRulePayload(
          await deps.cipher.decryptJson(rawKey, rulePayloadAad(rule.id), rule.encryptedPayload),
        );
      } catch (_error) {
        payload = { title: "Encrypted Rule", detail: "" };
      }
      items.push({ rule, payload });
    }
    return items;
  }

  async function decryptMakeups(
    rawKey: Uint8Array,
    makeups: readonly MakeupSnapshot[],
  ): Promise<readonly DecryptedMakeupItem[]> {
    const items: DecryptedMakeupItem[] = [];
    for (const makeup of makeups) {
      let payload: MakeupPayload;
      try {
        payload = parseMakeupPayload(
          await deps.cipher.decryptJson(
            rawKey,
            makeupPayloadAad(makeup.id),
            makeup.encryptedPayload,
          ),
        );
      } catch (_error) {
        payload = { title: "Encrypted Make-Up", detail: "" };
      }

      let pendingNote: string | null = null;
      if (makeup.pendingNoteEnc !== null) {
        try {
          pendingNote = extractOptionalNote(
            await deps.cipher.decryptJson(
              rawKey,
              makeupNoteAad(makeup.id, "pending_note"),
              makeup.pendingNoteEnc,
            ),
          );
        } catch (_error) {
          pendingNote = null;
        }
      }

      let lastFeedbackNote: string | null = null;
      if (makeup.lastFeedbackNoteEnc !== null) {
        try {
          lastFeedbackNote = extractOptionalNote(
            await deps.cipher.decryptJson(
              rawKey,
              makeupNoteAad(makeup.id, "feedback_note"),
              makeup.lastFeedbackNoteEnc,
            ),
          );
        } catch (_error) {
          lastFeedbackNote = null;
        }
      }

      items.push({ makeup, payload, pendingNote, lastFeedbackNote });
    }
    return items;
  }

  async function resolveSession(member: AuthenticatedMember): Promise<{
    readonly view: SessionView;
    readonly rawKey: Uint8Array | null;
  }> {
    const dto = await deps.api.getHouseholdState();
    if (!dto.initialized) {
      return { view: { kind: "uninitialized" }, rawKey: null };
    }

    const storedKey = await deps.keyStore.loadKey(keyScopeFor(member));
    if (storedKey === null) {
      return { view: { kind: "needs_pairing", household: dto.household }, rawKey: null };
    }

    const fingerprint = await deps.cipher.computeFingerprint(storedKey);
    if (fingerprint !== dto.household.keyFingerprint) {
      return { view: { kind: "needs_pairing", household: dto.household }, rawKey: null };
    }

    const decryptedProfile = await deps.cipher.decryptJson(
      storedKey,
      PROFILE_AAD,
      dto.household.encryptedProfile,
    );
    return {
      view: {
        kind: "ready",
        household: dto.household,
        profile: parseDecryptedProfile(decryptedProfile),
      },
      rawKey: storedKey,
    };
  }

  async function persistOfflineCache(): Promise<void> {
    if (state.member === null || state.session?.kind !== "ready" || currentRawKey === null) {
      return;
    }
    const now = nowFn();
    deps.offlineCache.saveLastMember(state.member);
    try {
      await deps.offlineCache.save(keyScopeFor(state.member), currentRawKey, {
        member: state.member,
        household: state.session.household,
        profile: state.session.profile,
        quests: state.questItems,
        rules: state.ruleItems,
        makeups: state.makeupItems,
        rewards: state.rewardItems,
        redemptions: state.redemptionItems,
        activity: state.activityItems,
        cachedAt: now,
      });
      setState({ cachedAt: now });
    } catch (_error) {
      setState({ cachedAt: null });
    }
  }

  async function tryRestoreOfflineCache(): Promise<boolean> {
    const lastMember = deps.offlineCache.loadLastMember();
    if (lastMember === null) {
      return false;
    }
    const rawKey = await deps.keyStore.loadKey(keyScopeFor(lastMember));
    if (rawKey === null) {
      return false;
    }
    const snapshot = await deps.offlineCache.load(keyScopeFor(lastMember), rawKey);
    if (snapshot === null) {
      return false;
    }
    currentRawKey = rawKey;
    setState({
      member: snapshot.member,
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
      cachedAt: snapshot.cachedAt,
      isOffline: true,
      liveConnected: false,
    });
    return true;
  }

  async function fetchWorkspaceData(
    rawKey: Uint8Array,
    includeInactiveRewards: boolean,
    epoch: number,
  ): Promise<boolean> {
    setState({
      loadingQuests: true,
      loadingRules: true,
      loadingMakeups: true,
      loadingShop: true,
      loadingActivity: true,
    });
    try {
      const [questsDto, rulesDto, makeupsDto, shopDto, activityDto] = await Promise.all([
        deps.api.listQuests(false),
        deps.api.listHouseRules(),
        deps.api.listMakeups(false),
        deps.api.listShop(includeInactiveRewards),
        deps.api.listActivity(30),
      ]);
      const [quests, rules, makeups, rewards, redemptions, activity] = await Promise.all([
        decryptQuests(rawKey, questsDto.quests),
        decryptHouseRules(rawKey, rulesDto.rules),
        decryptMakeups(rawKey, makeupsDto.makeups),
        decryptRewards(rawKey, shopDto.rewards),
        decryptRedemptions(rawKey, shopDto.redemptions),
        decryptActivityEntries(rawKey, activityDto.entries),
      ]);
      if (epoch !== requestEpoch) {
        return false;
      }
      setState({
        questItems: quests,
        ruleItems: rules,
        makeupItems: makeups,
        rewardItems: rewards,
        redemptionItems: redemptions,
        activityItems: activity,
        activityHasMore: activityDto.hasMore,
      });
      await persistOfflineCache();
      return true;
    } finally {
      if (epoch === requestEpoch) {
        setState({
          loadingQuests: false,
          loadingRules: false,
          loadingMakeups: false,
          loadingShop: false,
          loadingActivity: false,
        });
      }
    }
  }

  async function silentRefreshIfReady(): Promise<void> {
    if (state.member === null || !deps.onlineStatus.isOnline()) {
      return;
    }
    const myEpoch = requestEpoch;
    const member = state.member;
    try {
      const resolved = await resolveSession(member);
      if (myEpoch !== requestEpoch) {
        return;
      }
      currentRawKey = resolved.rawKey;
      setState({ session: resolved.view, isOffline: false });
      if (resolved.view.kind === "ready" && resolved.rawKey !== null) {
        await fetchWorkspaceData(
          resolved.rawKey,
          member.slot === resolved.view.household.assignerSlot,
          myEpoch,
        );
      }
    } catch (_error) {
      if (myEpoch === requestEpoch) {
        setState({ isOffline: !deps.onlineStatus.isOnline() });
      }
    }
  }

  function attachLiveSync(): void {
    if (disconnectLiveSync !== null) {
      disconnectLiveSync();
      disconnectLiveSync = null;
    }
    disconnectLiveSync = deps.liveSync.connect({
      onVersionChanged(version: number): void {
        if (state.session?.kind === "ready" && state.session.household.version >= version) {
          return;
        }
        void silentRefreshIfReady();
      },
      onStatusChange(connected: boolean): void {
        setState({ liveConnected: connected });
      },
      onResume(): void {
        void silentRefreshIfReady();
      },
    });
  }

  async function loadAll(): Promise<void> {
    const epoch = nextEpoch();
    setState({ loading: true, errorMessage: null, savedNotice: null });

    if (!deps.onlineStatus.isOnline()) {
      const restored = await tryRestoreOfflineCache();
      if (epoch !== requestEpoch) {
        return;
      }
      if (!restored) {
        setState({
          errorMessage: "You are offline and no local encrypted cache is stored yet.",
        });
      }
      setState({ loading: false });
      return;
    }

    try {
      const currentMember = await deps.api.getCurrentMember();
      if (epoch !== requestEpoch) {
        return;
      }
      deps.offlineCache.saveLastMember(currentMember);
      const resolved = await resolveSession(currentMember);
      if (epoch !== requestEpoch) {
        return;
      }
      currentRawKey = resolved.rawKey;
      setState({
        member: currentMember,
        session: resolved.view,
        isOffline: false,
      });

      if (resolved.view.kind === "ready" && resolved.rawKey !== null) {
        await fetchWorkspaceData(
          resolved.rawKey,
          currentMember.slot === resolved.view.household.assignerSlot,
          epoch,
        );
      } else {
        setState({
          activityItems: [],
          activityHasMore: false,
          questItems: [],
          ruleItems: [],
          makeupItems: [],
          rewardItems: [],
          redemptionItems: [],
        });
      }
      if (epoch === requestEpoch) {
        attachLiveSync();
      }
    } catch (error) {
      if (epoch !== requestEpoch) {
        return;
      }
      const restored = await tryRestoreOfflineCache();
      if (!restored) {
        currentRawKey = null;
        setState({
          member: null,
          session: null,
          errorMessage: errorText(error, "Unable to load session."),
        });
      }
    } finally {
      if (epoch === requestEpoch) {
        setState({ loading: false });
      }
    }
  }

  function sendEncryptedEventBestEffort(
    rawKey: Uint8Array,
    eventType: NotificationEventType,
    content: DecryptedPushContent,
  ): void {
    const eventId = deps.createId();
    void deps.cipher
      .encryptJson(rawKey, pushPayloadAad(eventId), content)
      .then((encryptedEnvelope) => deps.api.notifyPush({ eventId, eventType, encryptedEnvelope }))
      .catch(() => undefined);
  }

  async function encryptOptionalNote(
    rawKey: Uint8Array,
    aad: AadContext,
    rawNote: string,
  ): Promise<{ readonly note: string | null; readonly envelope: CipherEnvelope | null }> {
    const note = validateOptionalNote(rawNote);
    if (note === null) {
      return { note: null, envelope: null };
    }
    const envelope = await deps.cipher.encryptJson(rawKey, aad, { note });
    return { note, envelope };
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

    async start(): Promise<void> {
      deps.themeStore.apply(state.theme);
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

      await loadAll();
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
      setState({ errorMessage: null });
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
        household: {
          assignerSlot: household.assignerSlot,
          balance: household.balance,
          timezone: household.timezone,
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
      };
      return JSON.stringify(exportPayload, null, 2);
    },

    async switchDevMember(slot: MemberSlot): Promise<void> {
      setState({ justInitialized: false });
      deps.api.setDevMemberOverride(slot);
      await loadAll();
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
      setState({ busy: true, errorMessage: null });
      try {
        const validated = validateHouseholdProfile(profile);
        const rawKey = deps.cipher.generateRawKey();
        const keyFingerprint = await deps.cipher.computeFingerprint(rawKey);
        const encryptedProfile = await deps.cipher.encryptJson(rawKey, PROFILE_AAD, validated);
        const dto = await deps.api.initializeHousehold({
          assignerSlot,
          keyFingerprint,
          encryptedProfile,
          timezone: deps.platform.detectTimezone(),
        });
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household initialization failed.");
        }
        await deps.keyStore.saveKey(keyScopeFor(member), rawKey);
        currentRawKey = rawKey;
        setState({
          session: { kind: "ready", household: dto.household, profile: validated },
          justInitialized: true,
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(dto.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Initialization failed.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async pairWithKeyInput(rawInput: string): Promise<boolean> {
      if (state.member === null || state.session?.kind !== "needs_pairing") {
        return false;
      }
      const epoch = nextEpoch();
      const member = state.member;
      const expectedHousehold = state.session.household;
      setState({ busy: true, errorMessage: null });
      try {
        const rawKey = parseQrPayload(rawInput);
        const fingerprint = await deps.cipher.computeFingerprint(rawKey);
        if (fingerprint !== expectedHousehold.keyFingerprint) {
          throw new DomainError(
            "INVALID_INPUT",
            "This recovery key does not match your household. Please verify the key and try again.",
          );
        }
        const decryptedProfile = parseDecryptedProfile(
          await deps.cipher.decryptJson(rawKey, PROFILE_AAD, expectedHousehold.encryptedProfile),
        );
        await deps.keyStore.saveKey(keyScopeFor(member), rawKey);
        currentRawKey = rawKey;
        setState({
          session: { kind: "ready", household: expectedHousehold, profile: decryptedProfile },
          justInitialized: false,
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(expectedHousehold.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Pairing failed.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async updateProfile(profile: HouseholdProfile): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      nextEpoch();
      setState({ busy: true, errorMessage: null, savedNotice: null });
      try {
        const mergedQuickNotes = profile.quickNotes ?? state.session.profile.quickNotes;
        const validated = validateHouseholdProfile({
          ...profile,
          ...(mergedQuickNotes !== undefined ? { quickNotes: mergedQuickNotes } : {}),
        });
        const encryptedProfile = await deps.cipher.encryptJson(
          currentRawKey,
          PROFILE_AAD,
          validated,
        );
        const dto = await deps.api.updateHouseholdProfile({ encryptedProfile });
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        setState({
          session: { kind: "ready", household: dto.household, profile: validated },
          savedNotice: "Household labels saved.",
        });
        await persistOfflineCache();
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to save labels.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async saveQuickNotes(presets: readonly QuickNotePreset[]): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      nextEpoch();
      setState({ busy: true, errorMessage: null });
      try {
        const validatedPresets = validateQuickNotePresets(presets);
        const nextProfile = validateHouseholdProfile({
          ...state.session.profile,
          quickNotes: validatedPresets,
        });
        const encryptedProfile = await deps.cipher.encryptJson(
          currentRawKey,
          PROFILE_AAD,
          nextProfile,
        );
        const dto = await deps.api.updateHouseholdProfile({ encryptedProfile });
        if (!dto.initialized) {
          throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
        }
        setState({
          session: { kind: "ready", household: dto.household, profile: nextProfile },
        });
        await persistOfflineCache();
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to save quick notes.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async adjustPoints(input: {
      readonly kind: PointAdjustmentKind;
      readonly amount: number;
      readonly note: string;
    }): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const amount = validatePositivePointAmount(input.amount);
        const entryId = deps.createId();
        const { note, envelope } = await encryptOptionalNote(
          rawKey,
          activityMetaAad(entryId),
          input.note,
        );
        const response = await deps.api.adjustPoints({
          kind: input.kind,
          amount,
          entryId,
          encryptedMeta: envelope,
          idempotencyKey: deps.createId(),
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
          activityItems: [{ entry: response.entry, note }, ...state.activityItems],
        });
        await persistOfflineCache();
        const sign = input.kind === "bonus" ? "+" : "-";
        sendEncryptedEventBestEffort(rawKey, "points_adjusted", {
          title: `${profile.currencyEmoji} ${sign}${amount} ${profile.currencyName}`,
          body: note ?? "Balance updated",
          url: "/",
        });
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to adjust points.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async swapRoles(balanceMode: RoleSwapBalanceMode): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const response = await deps.api.swapRoles({
          balanceMode,
          resetEntryId: deps.createId(),
          swapEntryId: deps.createId(),
          idempotencyKey: deps.createId(),
        });
        const newActivityItems = await decryptActivityEntries(
          rawKey,
          [...response.entries].reverse(),
        );
        const existingIds = new Set(newActivityItems.map((item) => item.entry.id));
        const mergedActivity = [
          ...newActivityItems,
          ...state.activityItems.filter((item) => !existingIds.has(item.entry.id)),
        ];

        setState({
          session: { kind: "ready", household: response.household, profile },
          activityItems: mergedActivity,
        });

        // Refresh quests & shop visibility (e.g. inactive rewards for new assigner) without redundant GET /api/activity!
        const [questsDto, shopDto] = await Promise.all([
          deps.api.listQuests(false),
          deps.api.listShop(currentMemberIsAssigner(response.household.assignerSlot)),
        ]);
        const [quests, rewards, redemptions] = await Promise.all([
          decryptQuests(rawKey, questsDto.quests),
          decryptRewards(rawKey, shopDto.rewards),
          decryptRedemptions(rawKey, shopDto.redemptions),
        ]);
        if (epoch === requestEpoch) {
          setState({ questItems: quests, rewardItems: rewards, redemptionItems: redemptions });
          await persistOfflineCache();
        }

        sendEncryptedEventBestEffort(rawKey, "role_swapped", {
          title: "Roles Swapped",
          body:
            balanceMode === "reset"
              ? "Your roles swapped and the balance was reset to 0."
              : "Your roles swapped with the current balance kept.",
          url: "/",
        });
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to swap roles.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async refreshActivity(): Promise<void> {
      if (state.session?.kind !== "ready" || currentRawKey === null || state.isOffline) {
        return;
      }
      const epoch = requestEpoch;
      setState({ loadingActivity: true });
      try {
        const page = await deps.api.listActivity(30);
        const items = await decryptActivityEntries(currentRawKey, page.entries);
        if (epoch === requestEpoch) {
          setState({ activityItems: items, activityHasMore: page.hasMore });
        }
      } finally {
        setState({ loadingActivity: false });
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
      setState({ loadingActivity: true });
      try {
        const page = await deps.api.listActivity(30, lastSeq);
        const items = await decryptActivityEntries(currentRawKey, page.entries);
        if (epoch === requestEpoch) {
          setState({
            activityItems: [...state.activityItems, ...items],
            activityHasMore: page.hasMore,
          });
        }
      } finally {
        setState({ loadingActivity: false });
      }
    },

    async saveQuest(questId: string | null, draft: QuestDraftInput): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const household = state.session.household;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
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
          questPayloadAad(targetId),
          payload,
        );
        const result =
          questId === null
            ? await deps.api.createQuest({
                id: targetId,
                encryptedPayload,
                points,
                requiresApproval: draft.requiresApproval,
                recurrence,
              })
            : await deps.api.updateQuest(questId, {
                encryptedPayload,
                points,
                requiresApproval: draft.requiresApproval,
                recurrence,
              });
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const questsDto = await deps.api.listQuests(false);
        const quests = await decryptQuests(rawKey, questsDto.quests);
        if (epoch === requestEpoch) {
          setState({ questItems: quests });
          await persistOfflineCache();
        }
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to save quest.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async archiveQuest(questId: string): Promise<boolean> {
      if (state.session?.kind !== "ready") {
        return false;
      }
      nextEpoch();
      const household = state.session.household;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const result = await deps.api.archiveQuest(questId);
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
          questItems: state.questItems.filter((item) => item.quest.id !== questId),
        });
        await persistOfflineCache();
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to archive quest.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async completeQuest(item: DecryptedQuestItem, rawNote: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const entryId = deps.createId();
        const submissionId = deps.createId();
        const note = validateOptionalNote(rawNote);
        const encryptedNote =
          note === null
            ? null
            : await deps.cipher.encryptJson(rawKey, questNoteAad(item.quest.id, "pending_note"), {
                note,
              });
        const activityNote = note !== null ? `${item.payload.title} — ${note}` : item.payload.title;
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId),
          { note: activityNote },
        );
        const response = await deps.api.completeQuest(item.quest.id, {
          entryId,
          submissionId,
          encryptedNote,
          encryptedActivityMeta,
          idempotencyKey: deps.createId(),
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        if (item.quest.requiresApproval) {
          sendEncryptedEventBestEffort(rawKey, "quest_submitted", {
            title: "Quest Waiting for Approval",
            body: `${item.payload.title} (+${item.quest.points} ${profile.currencyName})`,
            url: "/",
          });
        }
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Quest action failed.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async approveQuest(item: DecryptedQuestItem, rawApprovalNote = ""): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const entryId = deps.createId();
        const { note: approvalNote, envelope: encryptedApprovalNote } = await encryptOptionalNote(
          rawKey,
          questNoteAad(item.quest.id, "approval_note"),
          rawApprovalNote,
        );
        const activityNote =
          approvalNote !== null
            ? `${item.payload.title} — ${approvalNote}`
            : item.pendingNote !== null
              ? `${item.payload.title} — ${item.pendingNote}`
              : item.payload.title;
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId),
          { note: activityNote },
        );
        const response = await deps.api.approveQuest(item.quest.id, {
          entryId,
          encryptedApprovalNote,
          encryptedActivityMeta,
          idempotencyKey: deps.createId(),
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        sendEncryptedEventBestEffort(rawKey, "quest_approved", {
          title: `${profile.currencyEmoji} +${item.quest.points} ${profile.currencyName}`,
          body: approvalNote ?? `Approved: ${item.payload.title}`,
          url: "/",
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to approve quest.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async rejectQuest(item: DecryptedQuestItem, rawNote: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const { note, envelope } = await encryptOptionalNote(
          rawKey,
          questNoteAad(item.quest.id, "rejection_note"),
          rawNote,
        );
        const response = await deps.api.rejectQuest(item.quest.id, {
          encryptedRejectionNote: envelope,
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        sendEncryptedEventBestEffort(rawKey, "quest_rejected", {
          title: "Quest Sent Back",
          body: note ?? item.payload.title,
          url: "/",
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to send quest back.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async saveHouseRule(ruleId: string | null, draft: HouseRuleDraftInput): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const household = state.session.household;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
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
          rulePayloadAad(targetId),
          payload,
        );
        const result =
          ruleId === null
            ? await deps.api.createHouseRule({
                id: targetId,
                encryptedPayload,
                defaultBonusPoints,
                defaultDeductionPoints,
              })
            : await deps.api.updateHouseRule(ruleId, {
                encryptedPayload,
                defaultBonusPoints,
                defaultDeductionPoints,
              });
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const rulesDto = await deps.api.listHouseRules();
        const rules = await decryptHouseRules(rawKey, rulesDto.rules);
        if (epoch === requestEpoch) {
          setState({ ruleItems: rules });
          await persistOfflineCache();
        }
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to save house rule.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async deleteHouseRule(ruleId: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      nextEpoch();
      const household = state.session.household;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const result = await deps.api.deleteHouseRule(ruleId);
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
          ruleItems: state.ruleItems.filter((item) => item.rule.id !== ruleId),
        });
        await persistOfflineCache();
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to delete house rule.") });
        return false;
      } finally {
        setState({ busy: false });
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
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const amount = validatePositivePointAmount(input.amount);
        const validatedNote = validateOptionalNote(input.note);
        const makeupPayload = input.createMakeup
          ? validateMakeupPayload({ title: input.makeupTitle, detail: input.makeupDetail })
          : null;
        const makeupPointsRestored = input.createMakeup
          ? validatePointsRestored(input.makeupPointsRestored)
          : 0;

        const entryId = deps.createId();
        const combinedNote =
          validatedNote !== null ? `${item.payload.title} — ${validatedNote}` : item.payload.title;
        const encryptedMeta = await deps.cipher.encryptJson(rawKey, activityMetaAad(entryId), {
          note: combinedNote,
        });
        const adjustResponse = await deps.api.adjustPoints({
          kind: "deduction",
          amount,
          entryId,
          encryptedMeta,
          idempotencyKey: deps.createId(),
        });

        let latestVersion = adjustResponse.household.version;
        if (makeupPayload !== null) {
          const makeupId = deps.createId();
          const encryptedMakeupPayload = await deps.cipher.encryptJson(
            rawKey,
            makeupPayloadAad(makeupId),
            makeupPayload,
          );
          const created = await deps.api.createMakeup({
            id: makeupId,
            ruleId: item.rule.id,
            encryptedPayload: encryptedMakeupPayload,
            pointsRestored: makeupPointsRestored,
          });
          latestVersion = created.version;
        }

        const nextHousehold = { ...adjustResponse.household, version: latestVersion };
        setState({
          session: { kind: "ready", household: nextHousehold, profile },
        });
        sendEncryptedEventBestEffort(rawKey, "points_adjusted", {
          title: `-${amount} ${profile.currencyEmoji} ${profile.currencyName}`,
          body: combinedNote,
          url: "/",
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(nextHousehold.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to record rule slip.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async createMakeup(draft: MakeupDraftInput): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const household = state.session.household;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const payload = validateMakeupPayload({ title: draft.title, detail: draft.detail });
        const pointsRestored = validatePointsRestored(draft.pointsRestored);
        const makeupId = deps.createId();
        const encryptedPayload = await deps.cipher.encryptJson(
          rawKey,
          makeupPayloadAad(makeupId),
          payload,
        );
        const result = await deps.api.createMakeup({
          id: makeupId,
          ruleId: draft.ruleId ?? null,
          encryptedPayload,
          pointsRestored,
        });
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const makeupsDto = await deps.api.listMakeups(false);
        const makeups = await decryptMakeups(rawKey, makeupsDto.makeups);
        if (epoch === requestEpoch) {
          setState({ makeupItems: makeups });
          await persistOfflineCache();
        }
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to assign make-up task.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async submitMakeupDone(item: DecryptedMakeupItem, rawNote = ""): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const { note, envelope } = await encryptOptionalNote(
          rawKey,
          makeupNoteAad(item.makeup.id, "pending_note"),
          rawNote,
        );
        const response = await deps.api.submitMakeupDone(item.makeup.id, {
          encryptedNote: envelope,
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        sendEncryptedEventBestEffort(rawKey, "quest_submitted", {
          title: "Make-Up Ready for Sign-Off",
          body: note !== null ? `${item.payload.title} — ${note}` : item.payload.title,
          url: "/",
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to submit make-up task.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async signOffMakeup(item: DecryptedMakeupItem): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const entryId = deps.createId();
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId),
          { note: item.payload.title },
        );
        const response = await deps.api.signOffMakeup(item.makeup.id, {
          entryId,
          encryptedActivityMeta,
          idempotencyKey: deps.createId(),
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        sendEncryptedEventBestEffort(rawKey, "quest_approved", {
          title:
            item.makeup.pointsRestored > 0
              ? `Make-Up Cleared (+${item.makeup.pointsRestored} ${profile.currencyEmoji})`
              : "Make-Up Cleared",
          body: item.payload.title,
          url: "/",
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to sign off on make-up task.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async sendBackMakeup(item: DecryptedMakeupItem, rawNote: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const { note, envelope } = await encryptOptionalNote(
          rawKey,
          makeupNoteAad(item.makeup.id, "feedback_note"),
          rawNote,
        );
        const response = await deps.api.sendBackMakeup(item.makeup.id, {
          encryptedFeedbackNote: envelope,
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        sendEncryptedEventBestEffort(rawKey, "quest_rejected", {
          title: "Make-Up Sent Back",
          body: note ?? item.payload.title,
          url: "/",
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to send make-up task back.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async saveReward(rewardId: string | null, draft: RewardDraftInput): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const household = state.session.household;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const payload = validateRewardPayload({
          title: draft.title,
          description: draft.description,
        });
        const cost = validatePositivePointAmount(draft.cost);
        const targetId = rewardId ?? deps.createId();
        const encryptedPayload = await deps.cipher.encryptJson(
          rawKey,
          rewardPayloadAad(targetId),
          payload,
        );
        const result =
          rewardId === null
            ? await deps.api.createReward({
                id: targetId,
                encryptedPayload,
                cost,
                stockRemaining: draft.stockRemaining,
                cooldownHours: draft.cooldownHours,
              })
            : await deps.api.updateReward(rewardId, {
                encryptedPayload,
                cost,
                stockRemaining: draft.stockRemaining,
                cooldownHours: draft.cooldownHours,
                active: draft.active,
              });
        setState({
          session: {
            kind: "ready",
            household: { ...household, version: result.version },
            profile,
          },
        });
        const shopDto = await deps.api.listShop(currentMemberIsAssigner(household.assignerSlot));
        const [rewards, redemptions] = await Promise.all([
          decryptRewards(rawKey, shopDto.rewards),
          decryptRedemptions(rawKey, shopDto.redemptions),
        ]);
        if (epoch === requestEpoch) {
          setState({ rewardItems: rewards, redemptionItems: redemptions });
          await persistOfflineCache();
        }
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to save reward.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async redeemReward(item: DecryptedRewardItem): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const redemptionId = deps.createId();
        const entryId = deps.createId();
        const encryptedSnapshot = await deps.cipher.encryptJson(
          rawKey,
          redemptionAad(redemptionId, "snapshot"),
          item.payload,
        );
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId),
          { note: item.payload.title },
        );
        const response = await deps.api.redeemReward(item.reward.id, {
          redemptionId,
          entryId,
          encryptedSnapshot,
          encryptedActivityMeta,
          idempotencyKey: deps.createId(),
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        sendEncryptedEventBestEffort(rawKey, "reward_redeemed", {
          title: "Reward Redeemed",
          body: `${item.payload.title} (-${item.reward.cost} ${profile.currencyName})`,
          url: "/",
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to redeem reward.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async fulfillRedemption(item: DecryptedRedemptionItem, rawNote: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const { note, envelope } = await encryptOptionalNote(
          rawKey,
          redemptionAad(item.redemption.id, "resolved_note"),
          rawNote,
        );
        const response = await deps.api.fulfillRedemption(item.redemption.id, {
          encryptedResolvedNote: envelope,
          idempotencyKey: deps.createId(),
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        sendEncryptedEventBestEffort(rawKey, "reward_fulfilled", {
          title: "Reward Fulfilled",
          body: note ?? item.snapshot.title,
          url: "/",
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to fulfill redemption.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    async refundRedemption(item: DecryptedRedemptionItem, rawNote: string): Promise<boolean> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        return false;
      }
      const epoch = nextEpoch();
      const rawKey = currentRawKey;
      const profile = state.session.profile;
      setState({ busy: true, errorMessage: null });
      try {
        const entryId = deps.createId();
        const { note, envelope } = await encryptOptionalNote(
          rawKey,
          redemptionAad(item.redemption.id, "resolved_note"),
          rawNote,
        );
        const activityNote =
          note !== null
            ? `Refund: ${item.snapshot.title} — ${note}`
            : `Refund: ${item.snapshot.title}`;
        const encryptedActivityMeta = await deps.cipher.encryptJson(
          rawKey,
          activityMetaAad(entryId),
          { note: activityNote },
        );
        const response = await deps.api.refundRedemption(item.redemption.id, {
          entryId,
          encryptedResolvedNote: envelope,
          encryptedActivityMeta,
          idempotencyKey: deps.createId(),
        });
        setState({
          session: { kind: "ready", household: response.household, profile },
        });
        await fetchWorkspaceData(
          rawKey,
          currentMemberIsAssigner(response.household.assignerSlot),
          epoch,
        );
        return true;
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to refund redemption.") });
        return false;
      } finally {
        setState({ busy: false });
      }
    },

    getPushConfig(): Promise<PushConfigDto> {
      return deps.api.getPushConfig();
    },

    loadDiscreetConfig(): Promise<DiscreetModeConfig> {
      return deps.discreetStore.load();
    },

    async saveDiscreetConfig(config: DiscreetModeConfig): Promise<DiscreetModeConfig> {
      const validated = validateDiscreetConfig(config);
      await deps.discreetStore.save(validated);
      return validated;
    },

    async getActivePushEvents(endpoint: string | null): Promise<readonly NotificationEventType[]> {
      if (endpoint === null) {
        return SUBSCRIBABLE_NOTIFICATION_EVENTS;
      }
      const subs = await deps.api.listPushSubscriptions();
      const match = subs.find((s) => s.endpoint === endpoint);
      return match?.enabledEvents ?? SUBSCRIBABLE_NOTIFICATION_EVENTS;
    },

    async savePushSubscription(input: {
      readonly endpoint: string;
      readonly p256dh: string;
      readonly auth: string;
      readonly enabledEvents: readonly NotificationEventType[];
    }): Promise<void> {
      await deps.api.savePushSubscription(input);
    },

    async removePushSubscription(endpoint: string): Promise<void> {
      await deps.api.deletePushSubscription(endpoint);
    },

    async sendTestPush(): Promise<PushDispatchResult> {
      if (state.session?.kind !== "ready" || currentRawKey === null) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Household is not ready.");
      }
      const eventId = deps.createId();
      const encryptedEnvelope = await deps.cipher.encryptJson(
        currentRawKey,
        pushPayloadAad(eventId),
        {
          title: `${state.session.profile.currencyEmoji} Starjar Test`,
          body: "End-to-end encrypted push decrypted locally on your device.",
          url: "/",
        },
      );
      return deps.api.notifyPush({
        eventId,
        eventType: "test_push",
        encryptedEnvelope,
      });
    },

    updateTheme(preference: ThemePreference): void {
      setState({ theme: preference });
      deps.themeStore.save(preference);
      deps.themeStore.apply(preference);
    },

    async enablePin(pin: string, blurOnBackground: boolean): Promise<void> {
      setState({ privacyLockBusy: true, errorMessage: null });
      try {
        const cfg = await deps.privacyLockService.enablePin(pin, blurOnBackground);
        setState({
          privacyLockConfig: cfg,
          savedNotice: "4-digit on-device PIN lock enabled.",
        });
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to enable PIN lock.") });
      } finally {
        setState({ privacyLockBusy: false });
      }
    },

    async disablePin(): Promise<void> {
      setState({ privacyLockBusy: true, errorMessage: null });
      try {
        const cfg = await deps.privacyLockService.disablePin();
        setState({
          privacyLockConfig: cfg,
          isLocked: false,
          lockError: null,
          savedNotice: "On-device PIN lock removed.",
        });
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to disable PIN lock.") });
      } finally {
        setState({ privacyLockBusy: false });
      }
    },

    async setBlurOnBackground(enabled: boolean): Promise<void> {
      setState({ privacyLockBusy: true, errorMessage: null });
      try {
        const cfg = await deps.privacyLockService.setBlurOnBackground(enabled);
        setState({ privacyLockConfig: cfg });
      } catch (error) {
        setState({ errorMessage: errorText(error, "Failed to update blur shield.") });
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
