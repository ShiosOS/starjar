<script setup lang="ts">
import { Sparkles } from "@lucide/vue";
import { onMounted, onUnmounted, ref } from "vue";
import type {
  ActivitySessionService,
  DecryptedActivityItem,
} from "../../application/activity/activity-session";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  OfflineCachePort,
  OnlineStatusPort,
  ThemePreferencesPort,
} from "../../application/device/device-ports";
import type { PrivacyLockService } from "../../application/device/privacy-lock-service";
import type {
  PlatformInfoPort,
  QrCodeGeneratorPort,
  QrDecoderPort,
} from "../../application/household/household-client-port";
import type {
  HouseholdSessionService,
  SessionViewState,
} from "../../application/household/household-session";
import type { BrowserPushPort } from "../../application/notifications/push-client-port";
import type { PushSessionService } from "../../application/notifications/push-session";
import type { KeyStorePort } from "../../application/privacy/crypto-port";
import type {
  DecryptedQuestItem,
  QuestDraftInput,
  QuestSessionService,
} from "../../application/quests/quest-session";
import type {
  DecryptedRedemptionItem,
  DecryptedRewardItem,
  RewardDraftInput,
  RewardSessionService,
} from "../../application/rewards/reward-session";
import type { LiveSyncPort } from "../../application/sync/live-sync-port";
import type { PointAdjustmentKind } from "../../domain/activity/activity-entry";
import {
  DEFAULT_PRIVACY_LOCK_CONFIG,
  type PrivacyLockConfig,
  type ThemePreference,
} from "../../domain/device/device-preferences";
import type { HouseholdProfile, RoleSwapBalanceMode } from "../../domain/household/household";
import type { AuthenticatedPartner, PartnerSlot } from "../../domain/household/partner-slot";
import type { NotificationEventType } from "../../domain/notifications/notification-event";
import BalanceHeader from "../components/BalanceHeader.vue";
import BottomTabBar from "../components/BottomTabBar.vue";
import DevPartnerSwitcher from "../components/DevPartnerSwitcher.vue";
import type { AppTab } from "../components/navigation";
import OfflineBanner from "../components/OfflineBanner.vue";
import PrivacyLockOverlay from "../components/PrivacyLockOverlay.vue";
import QuestActionSheet from "../components/QuestActionSheet.vue";
import QuestFormSheet from "../components/QuestFormSheet.vue";
import QuickAdjustSheet from "../components/QuickAdjustSheet.vue";
import RedemptionResolveSheet from "../components/RedemptionResolveSheet.vue";
import RewardFormSheet from "../components/RewardFormSheet.vue";
import RoleSwapSheet from "../components/RoleSwapSheet.vue";
import AppCard from "../components/ui/AppCard.vue";
import ActivityPage from "../pages/ActivityPage.vue";
import OnboardingPage from "../pages/OnboardingPage.vue";
import ProfileSettingsPage from "../pages/ProfileSettingsPage.vue";
import QuestsPage from "../pages/QuestsPage.vue";
import ShopPage from "../pages/ShopPage.vue";

const props = defineProps<{
  authClient: AuthSessionClientPort;
  sessionService: HouseholdSessionService;
  activityService: ActivitySessionService;
  questService: QuestSessionService;
  rewardService: RewardSessionService;
  pushService: PushSessionService;
  browserPush: BrowserPushPort;
  themeStore: ThemePreferencesPort;
  privacyLockService: PrivacyLockService;
  offlineCache: OfflineCachePort;
  keyStore: KeyStorePort;
  onlineStatus: OnlineStatusPort;
  liveSync: LiveSyncPort;
  qrGenerator: QrCodeGeneratorPort;
  qrDecoder: QrDecoderPort;
  platform: PlatformInfoPort;
}>();

const partner = ref<AuthenticatedPartner | null>(null);
const session = ref<SessionViewState | null>(null);
const activityItems = ref<readonly DecryptedActivityItem[]>([]);
const activityHasMore = ref(false);
const loadingActivity = ref(false);
const questItems = ref<readonly DecryptedQuestItem[]>([]);
const loadingQuests = ref(false);
const rewardItems = ref<readonly DecryptedRewardItem[]>([]);
const redemptionItems = ref<readonly DecryptedRedemptionItem[]>([]);
const loadingShop = ref(false);

const activeTab = ref<AppTab>("quests");
const adjustSheetOpen = ref(false);
const adjustSheetKind = ref<PointAdjustmentKind>("bonus");
const adjustSheetKey = ref(0);
const roleSwapSheetOpen = ref(false);
const roleSwapSheetKey = ref(0);
const questSheetOpen = ref(false);
const questSheetKey = ref(0);
const editingQuest = ref<DecryptedQuestItem | null>(null);
const questActionSheetOpen = ref(false);
const questActionSheetKey = ref(0);
const questActionMode = ref<"complete" | "reject">("complete");
const questActionItem = ref<DecryptedQuestItem | null>(null);
const rewardSheetOpen = ref(false);
const rewardSheetKey = ref(0);
const editingReward = ref<DecryptedRewardItem | null>(null);
const resolveSheetOpen = ref(false);
const resolveSheetKey = ref(0);
const resolveSheetMode = ref<"fulfill" | "refund">("fulfill");
const resolveSheetItem = ref<DecryptedRedemptionItem | null>(null);
const liveConnected = ref(false);

const theme = ref<ThemePreference>(props.themeStore.load());
const privacyLockConfig = ref<PrivacyLockConfig>(DEFAULT_PRIVACY_LOCK_CONFIG);
const privacyLockBusy = ref(false);
const isLocked = ref(false);
const verifyingPin = ref(false);
const lockError = ref<string | null>(null);

const isOffline = ref(!props.onlineStatus.isOnline());
const cachedAt = ref<number | null>(null);

const loading = ref(true);
const busy = ref(false);
const errorMessage = ref<string | null>(null);
const savedNotice = ref<string | null>(null);
const justInitialized = ref(false);

const showIosInstallGuide = props.platform.isIosNonStandalone();
let disconnectLiveSync: (() => void) | null = null;
let unsubscribeOnline: (() => void) | null = null;

async function refreshActivity(rawKey: Uint8Array): Promise<void> {
  loadingActivity.value = true;
  try {
    const page = await props.activityService.listActivity(rawKey, 30);
    activityItems.value = page.items;
    activityHasMore.value = page.hasMore;
  } finally {
    loadingActivity.value = false;
  }
}

async function refreshQuests(rawKey: Uint8Array): Promise<void> {
  loadingQuests.value = true;
  try {
    questItems.value = await props.questService.listQuests(rawKey);
  } finally {
    loadingQuests.value = false;
  }
}

async function refreshShop(rawKey: Uint8Array, includeInactive: boolean): Promise<void> {
  loadingShop.value = true;
  try {
    const shop = await props.rewardService.listShop(rawKey, includeInactive);
    rewardItems.value = shop.rewards;
    redemptionItems.value = shop.redemptions;
  } finally {
    loadingShop.value = false;
  }
}

function keyScopeForPartner(currentPartner: AuthenticatedPartner): string {
  return currentPartner.devMode ? `dev:${currentPartner.slot}` : "household-key";
}

async function persistOfflineCache(): Promise<void> {
  if (partner.value === null || session.value?.kind !== "ready") {
    return;
  }
  const now = Date.now();
  cachedAt.value = now;
  props.offlineCache.saveLastPartner(partner.value);
  try {
    await props.offlineCache.save(keyScopeForPartner(partner.value), session.value.rawKey, {
      partner: partner.value,
      household: session.value.household,
      profile: session.value.profile,
      quests: questItems.value,
      rewards: rewardItems.value,
      redemptions: redemptionItems.value,
      activity: activityItems.value,
      cachedAt: now,
    });
  } catch {
    return;
  }
}

async function tryRestoreOfflineCache(): Promise<boolean> {
  const lastPartner = props.offlineCache.loadLastPartner();
  if (lastPartner === null) {
    return false;
  }
  const rawKey = await props.keyStore.loadKey(keyScopeForPartner(lastPartner));
  if (rawKey === null) {
    return false;
  }
  const snapshot = await props.offlineCache.load(keyScopeForPartner(lastPartner), rawKey);
  if (snapshot === null) {
    return false;
  }
  partner.value = snapshot.partner;
  session.value = {
    kind: "ready",
    household: snapshot.household,
    profile: snapshot.profile,
    rawKey,
  };
  questItems.value = snapshot.quests;
  rewardItems.value = snapshot.rewards;
  redemptionItems.value = snapshot.redemptions;
  activityItems.value = snapshot.activity;
  activityHasMore.value = false;
  cachedAt.value = snapshot.cachedAt;
  isOffline.value = true;
  liveConnected.value = false;
  return true;
}

async function refreshWorkspaceData(
  rawKey: Uint8Array,
  includeInactiveRewards: boolean,
): Promise<void> {
  await Promise.all([
    refreshQuests(rawKey),
    refreshShop(rawKey, includeInactiveRewards),
    refreshActivity(rawKey),
  ]);
  await persistOfflineCache();
}

async function loadMoreActivity(): Promise<void> {
  if (session.value?.kind !== "ready" || loadingActivity.value || isOffline.value) {
    return;
  }
  const lastSeq = activityItems.value[activityItems.value.length - 1]?.entry.seq;
  if (lastSeq === undefined) {
    return;
  }
  loadingActivity.value = true;
  try {
    const page = await props.activityService.listActivity(session.value.rawKey, 30, lastSeq);
    activityItems.value = [...activityItems.value, ...page.items];
    activityHasMore.value = page.hasMore;
  } finally {
    loadingActivity.value = false;
  }
}

async function silentRefreshIfReady(): Promise<void> {
  if (partner.value === null || !props.onlineStatus.isOnline()) {
    return;
  }
  try {
    const nextSession = await props.sessionService.load(partner.value);
    session.value = nextSession;
    isOffline.value = false;
    if (nextSession.kind === "ready") {
      await refreshWorkspaceData(
        nextSession.rawKey,
        partner.value.slot === nextSession.household.assignerSlot,
      );
    }
  } catch {
    return;
  }
}

function attachLiveSync(): void {
  if (disconnectLiveSync !== null) {
    disconnectLiveSync();
    disconnectLiveSync = null;
  }
  disconnectLiveSync = props.liveSync.connect({
    onVersionChanged(version: number): void {
      if (session.value?.kind === "ready" && session.value.household.version >= version) {
        return;
      }
      void silentRefreshIfReady();
    },
    onStatusChange(connected: boolean): void {
      liveConnected.value = connected;
    },
    onResume(): void {
      void silentRefreshIfReady();
    },
  });
}

async function loadAll(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  savedNotice.value = null;

  if (!props.onlineStatus.isOnline()) {
    const restored = await tryRestoreOfflineCache();
    if (!restored) {
      errorMessage.value = "You are offline and no local encrypted cache is stored yet.";
    }
    loading.value = false;
    return;
  }

  try {
    const currentPartner = await props.authClient.getCurrentPartner();
    partner.value = currentPartner;
    props.offlineCache.saveLastPartner(currentPartner);
    const nextSession = await props.sessionService.load(currentPartner);
    session.value = nextSession;
    isOffline.value = false;
    if (nextSession.kind === "ready") {
      await refreshWorkspaceData(
        nextSession.rawKey,
        currentPartner.slot === nextSession.household.assignerSlot,
      );
    } else {
      activityItems.value = [];
      activityHasMore.value = false;
      questItems.value = [];
      rewardItems.value = [];
      redemptionItems.value = [];
    }
    attachLiveSync();
  } catch (error) {
    const restored = await tryRestoreOfflineCache();
    if (!restored) {
      partner.value = null;
      session.value = null;
      errorMessage.value = error instanceof Error ? error.message : "Unable to load session.";
    }
  } finally {
    loading.value = false;
  }
}

async function switchDevPartner(slot: PartnerSlot): Promise<void> {
  justInitialized.value = false;
  adjustSheetOpen.value = false;
  roleSwapSheetOpen.value = false;
  questSheetOpen.value = false;
  questActionSheetOpen.value = false;
  rewardSheetOpen.value = false;
  resolveSheetOpen.value = false;
  props.authClient.setDevPartnerOverride(slot);
  await loadAll();
}

function currentPartnerIsAssigner(assignerSlot: PartnerSlot): boolean {
  return partner.value !== null && partner.value.slot === assignerSlot;
}

function notifyPartner(
  rawKey: Uint8Array,
  eventType: NotificationEventType,
  title: string,
  body: string,
): void {
  void props.pushService
    .sendEncryptedEvent(rawKey, eventType, { title, body, url: "/" })
    .catch(() => undefined);
}

async function handleInitialize(payload: {
  assignerSlot: PartnerSlot;
  profile: HouseholdProfile;
}): Promise<void> {
  if (partner.value === null) {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const ready = await props.sessionService.initialize(
      partner.value,
      payload.assignerSlot,
      payload.profile,
    );
    session.value = ready;
    justInitialized.value = true;
    activeTab.value = "settings";
    await refreshWorkspaceData(
      ready.rawKey,
      currentPartnerIsAssigner(ready.household.assignerSlot),
    );
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Initialization failed.";
  } finally {
    busy.value = false;
  }
}

async function handlePair(rawInput: string): Promise<void> {
  if (partner.value === null || session.value?.kind !== "needs_pairing") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const ready = await props.sessionService.pairWithKeyInput(
      partner.value,
      session.value.household,
      rawInput,
    );
    session.value = ready;
    justInitialized.value = false;
    activeTab.value = "quests";
    await refreshWorkspaceData(
      ready.rawKey,
      currentPartnerIsAssigner(ready.household.assignerSlot),
    );
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Pairing failed.";
  } finally {
    busy.value = false;
  }
}

async function handleSaveProfile(profile: HouseholdProfile): Promise<void> {
  if (partner.value === null || session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  savedNotice.value = null;
  try {
    session.value = await props.sessionService.updateProfile(
      partner.value,
      session.value.rawKey,
      profile,
    );
    savedNotice.value = "Encrypted labels saved.";
    void persistOfflineCache();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to save labels.";
  } finally {
    busy.value = false;
  }
}

function openAdjustSheet(kind: PointAdjustmentKind): void {
  errorMessage.value = null;
  adjustSheetKind.value = kind;
  adjustSheetKey.value += 1;
  adjustSheetOpen.value = true;
}

async function handleAdjustPoints(payload: {
  kind: PointAdjustmentKind;
  amount: number;
  note: string;
}): Promise<void> {
  if (session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const result = await props.activityService.adjustPoints(session.value.rawKey, payload);
    session.value = {
      ...session.value,
      household: result.household,
    };
    activityItems.value = [result.item, ...activityItems.value];
    adjustSheetOpen.value = false;
    activeTab.value = "activity";
    void persistOfflineCache();
    const sign = payload.kind === "bonus" ? "+" : "-";
    notifyPartner(
      session.value.rawKey,
      "points_adjusted",
      `${session.value.profile.currencyEmoji} ${sign}${payload.amount} ${session.value.profile.currencyName}`,
      payload.note.trim() || "Balance updated",
    );
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to adjust points.";
  } finally {
    busy.value = false;
  }
}

function openRoleSwapSheet(): void {
  errorMessage.value = null;
  roleSwapSheetKey.value += 1;
  roleSwapSheetOpen.value = true;
}

async function handleSwapRoles(balanceMode: RoleSwapBalanceMode): Promise<void> {
  if (session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const nextSession = await props.sessionService.swapRoles(
      session.value.rawKey,
      session.value.profile,
      balanceMode,
    );
    session.value = nextSession;
    roleSwapSheetOpen.value = false;
    activeTab.value = "activity";
    notifyPartner(
      nextSession.rawKey,
      "role_swapped",
      "Roles Swapped",
      balanceMode === "reset"
        ? "Your roles swapped and the balance was reset to 0."
        : "Your roles swapped with the current balance kept.",
    );
    await refreshWorkspaceData(
      nextSession.rawKey,
      currentPartnerIsAssigner(nextSession.household.assignerSlot),
    );
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to swap roles.";
  } finally {
    busy.value = false;
  }
}

function openCreateQuestSheet(): void {
  errorMessage.value = null;
  editingQuest.value = null;
  questSheetKey.value += 1;
  questSheetOpen.value = true;
}

function openEditQuestSheet(item: DecryptedQuestItem): void {
  errorMessage.value = null;
  editingQuest.value = item;
  questSheetKey.value += 1;
  questSheetOpen.value = true;
}

async function handleSaveQuest(payload: {
  questId: string | null;
  draft: QuestDraftInput;
}): Promise<void> {
  if (session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const result =
      payload.questId === null
        ? await props.questService.createQuest(session.value.rawKey, payload.draft)
        : await props.questService.updateQuest(
            session.value.rawKey,
            payload.questId,
            payload.draft,
          );
    session.value = {
      ...session.value,
      household: {
        ...session.value.household,
        version: result.version,
      },
    };
    questSheetOpen.value = false;
    await refreshQuests(session.value.rawKey);
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to save quest.";
  } finally {
    busy.value = false;
  }
}

async function handleArchiveQuest(questId: string): Promise<void> {
  if (session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const result = await props.questService.archiveQuest(questId);
    session.value = {
      ...session.value,
      household: {
        ...session.value.household,
        version: result.version,
      },
    };
    questSheetOpen.value = false;
    questItems.value = questItems.value.filter((item) => item.quest.id !== questId);
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to archive quest.";
  } finally {
    busy.value = false;
  }
}

function openCompleteQuestSheet(item: DecryptedQuestItem): void {
  errorMessage.value = null;
  questActionMode.value = "complete";
  questActionItem.value = item;
  questActionSheetKey.value += 1;
  questActionSheetOpen.value = true;
}

function openRejectQuestSheet(item: DecryptedQuestItem): void {
  errorMessage.value = null;
  questActionMode.value = "reject";
  questActionItem.value = item;
  questActionSheetKey.value += 1;
  questActionSheetOpen.value = true;
}

async function handleQuestActionConfirm(payload: {
  mode: "complete" | "reject";
  item: DecryptedQuestItem;
  note: string;
}): Promise<void> {
  if (session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const result =
      payload.mode === "complete"
        ? await props.questService.completeQuest(session.value.rawKey, payload.item, payload.note)
        : await props.questService.rejectQuest(
            session.value.rawKey,
            payload.item.quest.id,
            payload.note,
          );
    session.value = {
      ...session.value,
      household: result.household,
    };
    questActionSheetOpen.value = false;
    if (payload.mode === "complete" && payload.item.quest.requiresApproval) {
      notifyPartner(
        session.value.rawKey,
        "quest_submitted",
        "Quest Waiting for Approval",
        `${payload.item.payload.title} (+${payload.item.quest.points} ${session.value.profile.currencyName})`,
      );
    } else if (payload.mode === "reject") {
      notifyPartner(
        session.value.rawKey,
        "quest_rejected",
        "Quest Sent Back",
        payload.note.trim() || payload.item.payload.title,
      );
    }
    await refreshWorkspaceData(
      session.value.rawKey,
      currentPartnerIsAssigner(result.household.assignerSlot),
    );
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Quest action failed.";
  } finally {
    busy.value = false;
  }
}

async function handleApproveQuest(item: DecryptedQuestItem): Promise<void> {
  if (session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const result = await props.questService.approveQuest(session.value.rawKey, item);
    session.value = {
      ...session.value,
      household: result.household,
    };
    notifyPartner(
      session.value.rawKey,
      "quest_approved",
      `${session.value.profile.currencyEmoji} +${item.quest.points} ${session.value.profile.currencyName}`,
      `Approved: ${item.payload.title}`,
    );
    await refreshWorkspaceData(
      session.value.rawKey,
      currentPartnerIsAssigner(result.household.assignerSlot),
    );
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to approve quest.";
  } finally {
    busy.value = false;
  }
}

function openCreateRewardSheet(): void {
  errorMessage.value = null;
  editingReward.value = null;
  rewardSheetKey.value += 1;
  rewardSheetOpen.value = true;
}

function openEditRewardSheet(item: DecryptedRewardItem): void {
  errorMessage.value = null;
  editingReward.value = item;
  rewardSheetKey.value += 1;
  rewardSheetOpen.value = true;
}

async function handleSaveReward(payload: {
  rewardId: string | null;
  draft: RewardDraftInput;
}): Promise<void> {
  if (session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const result =
      payload.rewardId === null
        ? await props.rewardService.createReward(session.value.rawKey, payload.draft)
        : await props.rewardService.updateReward(
            session.value.rawKey,
            payload.rewardId,
            payload.draft,
          );
    session.value = {
      ...session.value,
      household: {
        ...session.value.household,
        version: result.version,
      },
    };
    rewardSheetOpen.value = false;
    await refreshShop(
      session.value.rawKey,
      currentPartnerIsAssigner(session.value.household.assignerSlot),
    );
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to save reward.";
  } finally {
    busy.value = false;
  }
}

async function handleRedeemReward(item: DecryptedRewardItem): Promise<void> {
  if (session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const result = await props.rewardService.redeemReward(session.value.rawKey, item);
    session.value = {
      ...session.value,
      household: result.household,
    };
    notifyPartner(
      session.value.rawKey,
      "reward_redeemed",
      "Reward Redeemed",
      `${item.payload.title} (-${item.reward.cost} ${session.value.profile.currencyName})`,
    );
    await refreshWorkspaceData(
      session.value.rawKey,
      currentPartnerIsAssigner(result.household.assignerSlot),
    );
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to redeem reward.";
  } finally {
    busy.value = false;
  }
}

function openResolveRedemptionSheet(payload: {
  mode: "fulfill" | "refund";
  item: DecryptedRedemptionItem;
}): void {
  errorMessage.value = null;
  resolveSheetMode.value = payload.mode;
  resolveSheetItem.value = payload.item;
  resolveSheetKey.value += 1;
  resolveSheetOpen.value = true;
}

async function handleResolveRedemption(payload: {
  mode: "fulfill" | "refund";
  item: DecryptedRedemptionItem;
  note: string;
}): Promise<void> {
  if (session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    const result =
      payload.mode === "fulfill"
        ? await props.rewardService.fulfillRedemption(
            session.value.rawKey,
            payload.item.redemption.id,
            payload.note,
          )
        : await props.rewardService.refundRedemption(
            session.value.rawKey,
            payload.item,
            payload.note,
          );
    session.value = {
      ...session.value,
      household: result.household,
    };
    resolveSheetOpen.value = false;
    if (payload.mode === "fulfill") {
      notifyPartner(
        session.value.rawKey,
        "reward_fulfilled",
        "Reward Fulfilled",
        payload.note.trim() || payload.item.snapshot.title,
      );
    }
    await refreshWorkspaceData(
      session.value.rawKey,
      currentPartnerIsAssigner(result.household.assignerSlot),
    );
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to resolve redemption.";
  } finally {
    busy.value = false;
  }
}

function handleUpdateTheme(next: ThemePreference): void {
  theme.value = next;
  props.themeStore.save(next);
  props.themeStore.apply(next);
}

async function handleEnablePin(payload: { pin: string; blurOnBackground: boolean }): Promise<void> {
  privacyLockBusy.value = true;
  errorMessage.value = null;
  try {
    privacyLockConfig.value = await props.privacyLockService.enablePin(
      payload.pin,
      payload.blurOnBackground,
    );
    savedNotice.value = "4-digit on-device PIN lock enabled.";
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to enable PIN lock.";
  } finally {
    privacyLockBusy.value = false;
  }
}

async function handleDisablePin(): Promise<void> {
  privacyLockBusy.value = true;
  errorMessage.value = null;
  try {
    privacyLockConfig.value = await props.privacyLockService.disablePin();
    isLocked.value = false;
    lockError.value = null;
    savedNotice.value = "On-device PIN lock removed.";
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to disable PIN lock.";
  } finally {
    privacyLockBusy.value = false;
  }
}

async function handleToggleBlur(enabled: boolean): Promise<void> {
  privacyLockBusy.value = true;
  errorMessage.value = null;
  try {
    privacyLockConfig.value = await props.privacyLockService.setBlurOnBackground(enabled);
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to update blur shield.";
  } finally {
    privacyLockBusy.value = false;
  }
}

function handleLockNow(): void {
  lockError.value = null;
  isLocked.value = true;
}

async function handleVerifyPin(pin: string): Promise<void> {
  verifyingPin.value = true;
  lockError.value = null;
  try {
    const ok = await props.privacyLockService.verifyPin(pin);
    if (ok) {
      isLocked.value = false;
    } else {
      lockError.value = "Incorrect PIN. Try again.";
    }
  } finally {
    verifyingPin.value = false;
  }
}

function handleDismissBlur(): void {
  if (!privacyLockConfig.value.pinEnabled) {
    isLocked.value = false;
  }
}

function handleVisibilityChange(): void {
  if (
    document.hidden &&
    (privacyLockConfig.value.pinEnabled || privacyLockConfig.value.blurOnBackground)
  ) {
    lockError.value = null;
    isLocked.value = true;
  }
}

function handleWindowBlur(): void {
  if (privacyLockConfig.value.pinEnabled || privacyLockConfig.value.blurOnBackground) {
    lockError.value = null;
    isLocked.value = true;
  }
}

async function initializePrivacyLock(): Promise<void> {
  const cfg = await props.privacyLockService.loadConfig();
  privacyLockConfig.value = cfg;
  if (cfg.pinEnabled) {
    isLocked.value = true;
  }
}

onMounted(() => {
  props.themeStore.apply(theme.value);
  void initializePrivacyLock();
  void loadAll();
  unsubscribeOnline = props.onlineStatus.subscribe((online) => {
    isOffline.value = !online;
    if (online) {
      void loadAll();
    } else {
      liveConnected.value = false;
    }
  });
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("blur", handleWindowBlur);
});

onUnmounted(() => {
  if (disconnectLiveSync !== null) {
    disconnectLiveSync();
    disconnectLiveSync = null;
  }
  if (unsubscribeOnline !== null) {
    unsubscribeOnline();
    unsubscribeOnline = null;
  }
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  window.removeEventListener("blur", handleWindowBlur);
});
</script>

<template>
  <main
    :class="[
      'mx-auto flex min-h-dvh max-w-md flex-col justify-between px-5 safe-top',
      session?.kind === 'ready' ? 'pb-24' : 'safe-bottom',
      isLocked ? 'pointer-events-none blur-md select-none' : '',
    ]"
  >
    <div class="space-y-4">
      <header class="space-y-3 py-4">
        <div class="flex items-center gap-3">
          <div
            class="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-warning shadow-md"
          >
            <Sparkles class="h-5 w-5" />
          </div>
          <div>
            <h1 class="text-lg font-semibold tracking-tight text-ink">Our Points</h1>
            <p class="text-xs text-ink-subtle">Private end-to-end encrypted couples PWA</p>
          </div>
        </div>

        <DevPartnerSwitcher
          v-if="partner !== null && partner.devMode"
          :active-slot="partner.slot"
          :busy="loading || busy || isOffline"
          @select="switchDevPartner"
        />

        <OfflineBanner v-if="isOffline" :cached-at="cachedAt" />
      </header>

      <AppCard v-if="loading">
        <p class="text-sm text-ink-muted">Loading encrypted household...</p>
      </AppCard>

      <AppCard v-else-if="partner === null || session === null">
        <p class="text-sm text-danger">{{ errorMessage ?? "Unable to reach household." }}</p>
      </AppCard>

      <OnboardingPage
        v-else-if="session.kind === 'uninitialized'"
        mode="uninitialized"
        :current-slot="partner.slot"
        :show-ios-install-guide="showIosInstallGuide"
        :busy="busy || isOffline"
        :error-message="errorMessage"
        :qr-decoder="qrDecoder"
        @initialize="handleInitialize"
        @pair="handlePair"
      />

      <OnboardingPage
        v-else-if="session.kind === 'needs_pairing'"
        mode="needs_pairing"
        :current-slot="partner.slot"
        :household="session.household"
        :show-ios-install-guide="showIosInstallGuide"
        :busy="busy || isOffline"
        :error-message="errorMessage"
        :qr-decoder="qrDecoder"
        @initialize="handleInitialize"
        @pair="handlePair"
      />

      <template v-else>
        <BalanceHeader
          :current-slot="partner.slot"
          :household="session.household"
          :profile="session.profile"
          :live-connected="liveConnected"
          :offline="isOffline"
          @open-adjust="openAdjustSheet"
        />

        <QuestsPage
          v-if="activeTab === 'quests'"
          :current-slot="partner.slot"
          :household="session.household"
          :profile="session.profile"
          :items="questItems"
          :loading="loadingQuests"
          :busy="busy || isOffline"
          @open-create="openCreateQuestSheet"
          @open-edit="openEditQuestSheet"
          @archive="handleArchiveQuest"
          @open-complete="openCompleteQuestSheet"
          @approve="handleApproveQuest"
          @open-reject="openRejectQuestSheet"
        />

        <ShopPage
          v-else-if="activeTab === 'shop'"
          :current-slot="partner.slot"
          :household="session.household"
          :profile="session.profile"
          :rewards="rewardItems"
          :redemptions="redemptionItems"
          :loading="loadingShop"
          :busy="busy || isOffline"
          @open-create-reward="openCreateRewardSheet"
          @open-edit-reward="openEditRewardSheet"
          @redeem-reward="handleRedeemReward"
          @open-resolve-redemption="openResolveRedemptionSheet"
        />

        <ActivityPage
          v-else-if="activeTab === 'activity'"
          :items="activityItems"
          :has-more="activityHasMore && !isOffline"
          :loading="loadingActivity"
          :profile="session.profile"
          @refresh="refreshActivity(session.rawKey)"
          @load-more="loadMoreActivity"
        />

        <ProfileSettingsPage
          v-else
          :key="`${partner.slot}-${session.household.version}`"
          :current-slot="partner.slot"
          :household="session.household"
          :profile="session.profile"
          :raw-key="session.rawKey"
          :qr-generator="qrGenerator"
          :push-service="pushService"
          :browser-push="browserPush"
          :theme="theme"
          :privacy-lock-config="privacyLockConfig"
          :privacy-lock-busy="privacyLockBusy"
          :initially-show-pairing="justInitialized"
          :busy="busy || isOffline"
          :error-message="errorMessage"
          :saved-notice="savedNotice"
          @save-profile="handleSaveProfile"
          @open-role-swap="openRoleSwapSheet"
          @update-theme="handleUpdateTheme"
          @enable-pin="handleEnablePin"
          @disable-pin="handleDisablePin"
          @toggle-blur="handleToggleBlur"
          @lock-now="handleLockNow"
        />

        <QuickAdjustSheet
          :key="adjustSheetKey"
          :open="adjustSheetOpen"
          :initial-kind="adjustSheetKind"
          :current-balance="session.household.balance"
          :profile="session.profile"
          :busy="busy"
          :error-message="errorMessage"
          @update:open="adjustSheetOpen = $event"
          @submit="handleAdjustPoints"
        />

        <RoleSwapSheet
          :key="roleSwapSheetKey"
          :open="roleSwapSheetOpen"
          :household="session.household"
          :profile="session.profile"
          :busy="busy"
          :error-message="errorMessage"
          @update:open="roleSwapSheetOpen = $event"
          @confirm="handleSwapRoles"
        />

        <QuestFormSheet
          :key="questSheetKey"
          :open="questSheetOpen"
          :editing-item="editingQuest"
          :profile="session.profile"
          :timezone="session.household.timezone"
          :busy="busy"
          :error-message="errorMessage"
          @update:open="questSheetOpen = $event"
          @submit="handleSaveQuest"
          @archive="handleArchiveQuest"
        />

        <QuestActionSheet
          :key="questActionSheetKey"
          :open="questActionSheetOpen"
          :mode="questActionMode"
          :item="questActionItem"
          :profile="session.profile"
          :busy="busy"
          :error-message="errorMessage"
          @update:open="questActionSheetOpen = $event"
          @confirm="handleQuestActionConfirm"
        />

        <RewardFormSheet
          :key="rewardSheetKey"
          :open="rewardSheetOpen"
          :editing-item="editingReward"
          :profile="session.profile"
          :busy="busy"
          :error-message="errorMessage"
          @update:open="rewardSheetOpen = $event"
          @submit="handleSaveReward"
        />

        <RedemptionResolveSheet
          :key="resolveSheetKey"
          :open="resolveSheetOpen"
          :mode="resolveSheetMode"
          :item="resolveSheetItem"
          :profile="session.profile"
          :busy="busy"
          :error-message="errorMessage"
          @update:open="resolveSheetOpen = $event"
          @confirm="handleResolveRedemption"
        />
      </template>
    </div>

    <BottomTabBar
      v-if="session?.kind === 'ready'"
      :active-tab="activeTab"
      @select="activeTab = $event"
    />

    <footer v-else class="py-4 text-center text-xs text-ink-subtle">
      iOS &amp; Android PWA &middot; AES-256-GCM End-to-End Encrypted
    </footer>
  </main>

  <PrivacyLockOverlay
    v-if="isLocked"
    :pin-required="privacyLockConfig.pinEnabled"
    :verifying="verifyingPin"
    :error-message="lockError"
    @submit-pin="handleVerifyPin"
    @dismiss-blur="handleDismissBlur"
  />
</template>
