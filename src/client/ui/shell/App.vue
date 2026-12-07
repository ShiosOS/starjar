<script setup lang="ts">
import {
  AlertTriangle,
  Archive,
  ChevronDown,
  Eye,
  Plus,
  RotateCcw,
  Settings,
  X,
} from "@lucide/vue";
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from "vue";
import type { PointAdjustmentKind } from "../../../shared/domain/activity/activity-entry";
import type {
  CustomThemeScope,
  SavedCustomTheme,
} from "../../../shared/domain/device/device-preferences";
import {
  earnerDisplayName,
  type HouseholdProfile,
  type RoleSwapBalanceMode,
} from "../../../shared/domain/household/household";
import { otherMemberSlot, type MemberSlot } from "../../../shared/domain/household/member-slot";
import { actorSlotForJarRole, isJarOrganizerRole } from "../../../shared/domain/jars/jar";
import type { AppController } from "../../application/app-controller";
import type {
  BrowserPushPort,
  CreateNewJarInput,
  DecryptedHouseRuleItem,
  DecryptedMakeupItem,
  DecryptedQuestItem,
  DecryptedRedemptionItem,
  DecryptedRewardItem,
  HouseRuleDraftInput,
  MakeupDraftInput,
  QrDecoderPort,
  QuestDraftInput,
  RewardDraftInput,
  RuleSlipInput,
  SaveCustomThemeInput,
} from "../../application/ports";
import BalanceHeader from "../components/BalanceHeader.vue";
import BottomTabBar from "../components/BottomTabBar.vue";
import DevMemberSwitcher from "../components/DevMemberSwitcher.vue";
import HeaderEmblem from "../components/HeaderEmblem.vue";
import { jarDisplayLabel } from "../components/jar-display";
import type { AppTab } from "../components/navigation";
import OfflineBanner from "../components/OfflineBanner.vue";
import AppButton from "../components/ui/AppButton.vue";
import AppCard from "../components/ui/AppCard.vue";
import QuestsPage from "../pages/QuestsPage.vue";
import { provideAppController } from "../stores/use-app";

const AdminMembersSheet = defineAsyncComponent(() => import("../components/AdminMembersSheet.vue"));
const CreateJarSheet = defineAsyncComponent(() => import("../components/CreateJarSheet.vue"));
const DiagnosticsSheet = defineAsyncComponent(() => import("../components/DiagnosticsSheet.vue"));
const JarMembersSheet = defineAsyncComponent(() => import("../components/JarMembersSheet.vue"));
const JarSwitcherSheet = defineAsyncComponent(() => import("../components/JarSwitcherSheet.vue"));
const MakeupActionSheet = defineAsyncComponent(() => import("../components/MakeupActionSheet.vue"));
const MakeupFormSheet = defineAsyncComponent(() => import("../components/MakeupFormSheet.vue"));
const PrivacyLockOverlay = defineAsyncComponent(
  () => import("../components/PrivacyLockOverlay.vue"),
);
const QuestActionSheet = defineAsyncComponent(() => import("../components/QuestActionSheet.vue"));
const QuestFormSheet = defineAsyncComponent(() => import("../components/QuestFormSheet.vue"));
const QuickAdjustSheet = defineAsyncComponent(() => import("../components/QuickAdjustSheet.vue"));
const RedemptionResolveSheet = defineAsyncComponent(
  () => import("../components/RedemptionResolveSheet.vue"),
);
const RewardFormSheet = defineAsyncComponent(() => import("../components/RewardFormSheet.vue"));
const RoleSwapSheet = defineAsyncComponent(() => import("../components/RoleSwapSheet.vue"));
const RuleFormSheet = defineAsyncComponent(() => import("../components/RuleFormSheet.vue"));
const RuleSlipSheet = defineAsyncComponent(() => import("../components/RuleSlipSheet.vue"));
const ThemeEditorSheet = defineAsyncComponent(() => import("../components/ThemeEditorSheet.vue"));
const ActivityPage = defineAsyncComponent(() => import("../pages/ActivityPage.vue"));
const OnboardingPage = defineAsyncComponent(() => import("../pages/OnboardingPage.vue"));
const ProfileSettingsPage = defineAsyncComponent(() => import("../pages/ProfileSettingsPage.vue"));
const RulesPage = defineAsyncComponent(() => import("../pages/RulesPage.vue"));
const ShopPage = defineAsyncComponent(() => import("../pages/ShopPage.vue"));

const props = defineProps<{
  controller: AppController;
  browserPush: BrowserPushPort;
  qrDecoder: QrDecoderPort;
  initialJarId?: string;
}>();

const { controller, state } = provideAppController({
  controller: props.controller,
  browserPush: props.browserPush,
  qrDecoder: props.qrDecoder,
});

const effectiveSlot = computed<MemberSlot>(() => {
  if (state.value.activeJarSummary !== null) {
    return actorSlotForJarRole(state.value.activeJarSummary.jar, state.value.activeJarSummary.role);
  }
  return state.value.member?.slot ?? "member_a";
});

const displaySlot = computed<MemberSlot>(() => {
  if (state.value.previewAsEarner && state.value.session?.kind === "ready") {
    return otherMemberSlot(state.value.session.household.assignerSlot);
  }
  return effectiveSlot.value;
});

const previewEarnerName = computed<string>(() => {
  if (state.value.session?.kind !== "ready") {
    return "";
  }
  return earnerDisplayName(state.value.session.profile, state.value.session.household.assignerSlot);
});

const displayedRewards = computed<readonly DecryptedRewardItem[]>(() =>
  state.value.previewAsEarner
    ? state.value.rewardItems.filter((item) => item.reward.active)
    : state.value.rewardItems,
);

const canCreateJars = computed(
  () => state.value.member?.canCreateJars === true || state.value.member?.isAdmin === true,
);

const isArchivedJar = computed(() => state.value.activeJarSummary?.jar.status === "archived");

const showJarSwitcher = computed(
  () =>
    state.value.member !== null &&
    state.value.session !== null &&
    state.value.session.kind !== "uninitialized" &&
    (state.value.jars.length > 1 || canCreateJars.value),
);

const jarSwitcherLabel = computed<string>(() => {
  const active = state.value.activeJarSummary;
  if (active === null) {
    return "Jars";
  }
  if (active.profile === null && active.needsPairing) {
    return "Link Jar";
  }
  return jarDisplayLabel(active);
});

const otherJarsPendingCount = computed<number>(() =>
  state.value.jars
    .filter((item) => item.jar.id !== state.value.activeJarId && item.jar.status === "active")
    .reduce((sum, item) => sum + item.pendingApprovalsCount, 0),
);

const copyableJars = computed(() =>
  state.value.jars.filter(
    (item) => !item.needsPairing && item.profile !== null && isJarOrganizerRole(item.role),
  ),
);

const activeInstanceMembersCount = computed(
  () => state.value.instanceMembers.filter((item) => item.revokedAt === null).length,
);

const pinnedGoal = computed<DecryptedRewardItem | null>(() => {
  if (state.value.session?.kind !== "ready") {
    return null;
  }
  const pinnedId = state.value.session.household.pinnedRewardId;
  if (pinnedId === null) {
    return null;
  }
  return (
    state.value.rewardItems.find((item) => item.reward.id === pinnedId && item.reward.active) ??
    null
  );
});

const undoToastLabel = computed<string>(() => {
  const adjustment = state.value.undoableAdjustment;
  if (adjustment === null || state.value.session?.kind !== "ready") {
    return "";
  }
  const currency = state.value.session.profile.currencyName;
  return adjustment.kind === "bonus"
    ? `Awarded +${adjustment.amount} ${currency}`
    : `Deducted -${adjustment.amount} ${currency}`;
});

function handleUndoToastAnimationEnd(event: AnimationEvent): void {
  if (event.elapsedTime >= 1) {
    controller.dismissUndoToast();
  }
}

type ActiveSheetInput =
  | { readonly kind: "jar_switcher" }
  | { readonly kind: "create_jar"; readonly created: boolean }
  | { readonly kind: "jar_members" }
  | { readonly kind: "admin_members" }
  | { readonly kind: "adjust"; readonly initialKind: PointAdjustmentKind }
  | { readonly kind: "role_swap" }
  | { readonly kind: "diagnostics" }
  | { readonly kind: "quest_form"; readonly editing: DecryptedQuestItem | null }
  | {
      readonly kind: "quest_action";
      readonly mode: "complete" | "approve" | "reject";
      readonly item: DecryptedQuestItem;
    }
  | { readonly kind: "rule_form"; readonly editing: DecryptedHouseRuleItem | null }
  | { readonly kind: "rule_slip"; readonly item: DecryptedHouseRuleItem }
  | { readonly kind: "makeup_form" }
  | {
      readonly kind: "makeup_action";
      readonly mode: "done" | "send_back";
      readonly item: DecryptedMakeupItem;
    }
  | { readonly kind: "reward_form"; readonly editing: DecryptedRewardItem | null }
  | {
      readonly kind: "redemption_resolve";
      readonly mode: "fulfill" | "refund";
      readonly item: DecryptedRedemptionItem;
    }
  | {
      readonly kind: "theme_editor";
      readonly editing: SavedCustomTheme | null;
      readonly remixing: SavedCustomTheme | null;
    };

type ActiveSheet = ActiveSheetInput & { readonly key: number };

const activeTab = ref<AppTab>("tasks");
const lastContentTab = ref<Exclude<AppTab, "settings">>("tasks");
const initialPairingDismissed = ref(false);
const activeSheet = ref<ActiveSheet | null>(null);
let sheetNonce = 0;

const showShellError = computed(
  () =>
    state.value.session?.kind === "ready" &&
    activeSheet.value === null &&
    activeTab.value !== "settings" &&
    state.value.errorMessage !== null,
);

const showUndoToast = computed(
  () =>
    state.value.session?.kind === "ready" &&
    !state.value.previewAsEarner &&
    state.value.undoableAdjustment !== null,
);

function scrollToTop(): void {
  if (typeof window !== "undefined") {
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

function openSheet(sheet: ActiveSheetInput): void {
  controller.clearError();
  sheetNonce += 1;
  activeSheet.value = { ...sheet, key: sheetNonce };
}

function closeActiveSheet(): void {
  activeSheet.value = null;
}

function handleSheetOpenChange(kind: ActiveSheet["kind"], open: boolean): void {
  if (!open && activeSheet.value?.kind === kind) {
    closeActiveSheet();
  }
}

function openCreateJarSheet(): void {
  void controller.loadInstanceMembers();
  openSheet({ kind: "create_jar", created: false });
}

function openJarMembersSheet(): void {
  void controller.loadInstanceMembers();
  openSheet({ kind: "jar_members" });
}

function openAdminMembersSheet(): void {
  void controller.loadInstanceMembers();
  openSheet({ kind: "admin_members" });
}

function selectTab(tab: AppTab): void {
  controller.dismissPreviewNotice();
  if (tab !== "settings") {
    lastContentTab.value = tab;
    if (activeTab.value === "settings") {
      initialPairingDismissed.value = true;
    }
  }
  activeTab.value = tab;
  scrollToTop();
}

function handleEnterPreview(): void {
  if (controller.setPreviewAsEarner(true)) {
    closeActiveSheet();
    lastContentTab.value = "tasks";
    activeTab.value = "tasks";
    scrollToTop();
  }
}

function handleExitPreview(): void {
  closeActiveSheet();
  controller.setPreviewAsEarner(false);
}

async function handleSelectJar(jarId: string): Promise<void> {
  closeActiveSheet();
  await controller.selectJar(jarId);
  if (state.value.session?.kind === "ready") {
    lastContentTab.value = "tasks";
    activeTab.value = "tasks";
    scrollToTop();
  }
}

async function handleCreateJar(input: CreateNewJarInput): Promise<void> {
  const result = await controller.createNewJar(input);
  if (result !== null) {
    lastContentTab.value = "tasks";
    activeTab.value = "tasks";
    sheetNonce += 1;
    activeSheet.value = { kind: "create_jar", created: true, key: sheetNonce };
  }
}

async function handleDeleteActiveJar(): Promise<void> {
  const ok = await controller.deleteJar(state.value.activeJarId);
  if (ok) {
    closeActiveSheet();
    activeTab.value = "tasks";
  }
}

async function handleSwitchDevMember(slot: MemberSlot): Promise<void> {
  closeActiveSheet();
  await controller.switchDevMember(slot);
}

async function handleInitialize(payload: {
  assignerSlot: MemberSlot;
  profile: HouseholdProfile;
}): Promise<void> {
  const ok = await controller.initializeHousehold(payload.assignerSlot, payload.profile);
  if (ok) {
    initialPairingDismissed.value = false;
    activeTab.value = "settings";
  }
}

async function handlePair(rawInput: string): Promise<void> {
  lastContentTab.value = "tasks";
  activeTab.value = "tasks";
  await controller.pairWithKeyInput(rawInput);
}

async function handleAdjustPoints(payload: {
  kind: PointAdjustmentKind;
  amount: number;
  note: string;
}): Promise<void> {
  const ok = await controller.adjustPoints(payload);
  if (ok) {
    closeActiveSheet();
    activeTab.value = "history";
  }
}

async function handleSwapRoles(balanceMode: RoleSwapBalanceMode): Promise<void> {
  const ok = await controller.swapRoles(balanceMode);
  if (ok) {
    closeActiveSheet();
    activeTab.value = "history";
  }
}

async function handleSaveQuest(payload: {
  questId: string | null;
  draft: QuestDraftInput;
}): Promise<void> {
  const ok = await controller.saveQuest(payload.questId, payload.draft);
  if (ok) {
    closeActiveSheet();
  }
}

async function handleArchiveQuest(questId: string): Promise<void> {
  const ok = await controller.archiveQuest(questId);
  if (ok) {
    closeActiveSheet();
  }
}

async function handleQuestActionConfirm(payload: {
  mode: "complete" | "approve" | "reject";
  item: DecryptedQuestItem;
  note: string;
}): Promise<void> {
  const ok =
    payload.mode === "complete"
      ? await controller.completeQuest(payload.item, payload.note)
      : payload.mode === "approve"
        ? await controller.approveQuest(payload.item, payload.note)
        : await controller.rejectQuest(payload.item, payload.note);
  if (ok || state.value.previewAsEarner) {
    closeActiveSheet();
  }
}

async function handleSaveRule(payload: {
  ruleId: string | null;
  draft: HouseRuleDraftInput;
}): Promise<void> {
  const ok = await controller.saveHouseRule(payload.ruleId, payload.draft);
  if (ok) {
    closeActiveSheet();
  }
}

async function handleDeleteRule(ruleId: string): Promise<void> {
  const ok = await controller.deleteHouseRule(ruleId);
  if (ok) {
    closeActiveSheet();
  }
}

async function handleRecordRuleSlip(payload: {
  item: DecryptedHouseRuleItem;
  input: RuleSlipInput;
}): Promise<void> {
  const ok = await controller.recordRuleSlip(payload.item, payload.input);
  if (ok) {
    closeActiveSheet();
  }
}

async function handleCreateMakeup(draft: MakeupDraftInput): Promise<void> {
  const ok = await controller.createMakeup(draft);
  if (ok) {
    closeActiveSheet();
  }
}

async function handleMakeupActionConfirm(payload: {
  mode: "done" | "send_back";
  item: DecryptedMakeupItem;
  note: string;
}): Promise<void> {
  const ok =
    payload.mode === "done"
      ? await controller.submitMakeupDone(payload.item, payload.note)
      : await controller.sendBackMakeup(payload.item, payload.note);
  if (ok || state.value.previewAsEarner) {
    closeActiveSheet();
  }
}

async function handleSaveReward(payload: {
  rewardId: string | null;
  draft: RewardDraftInput;
}): Promise<void> {
  const ok = await controller.saveReward(payload.rewardId, payload.draft);
  if (ok) {
    closeActiveSheet();
  }
}

async function handleResolveRedemption(payload: {
  mode: "fulfill" | "refund";
  item: DecryptedRedemptionItem;
  note: string;
}): Promise<void> {
  const ok =
    payload.mode === "fulfill"
      ? await controller.fulfillRedemption(payload.item, payload.note)
      : await controller.refundRedemption(payload.item, payload.note);
  if (ok) {
    closeActiveSheet();
  }
}

async function handleSaveCustomTheme(input: SaveCustomThemeInput): Promise<void> {
  const ok = await controller.saveCustomTheme(input);
  if (ok || state.value.previewAsEarner) {
    closeActiveSheet();
  }
}

async function handleDeleteCustomTheme(payload: {
  scope: CustomThemeScope;
  themeId: string;
}): Promise<void> {
  const ok = await controller.deleteCustomTheme(payload.scope, payload.themeId);
  if ((ok || state.value.previewAsEarner) && activeSheet.value?.kind === "theme_editor") {
    closeActiveSheet();
  }
}

const updateAvailable = ref(false);
let unsubscribeUpdates: (() => void) | null = null;

function handleExportData(): void {
  const json = controller.exportHouseholdJson();
  if (json === null) {
    return;
  }
  const dateStamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `starjar-backup-${dateStamp}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function handleApplyUpdate(): void {
  void props.browserPush.applyUpdate();
}

function handleVisibilityChange(): void {
  if (document.hidden) {
    controller.lockOnBackground();
  }
}

function handleWindowBlur(): void {
  controller.lockOnBackground();
}

onMounted(() => {
  void controller.start(props.initialJarId);
  unsubscribeUpdates = props.browserPush.subscribeToUpdates(() => {
    updateAvailable.value = true;
  });
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("blur", handleWindowBlur);
});

onUnmounted(() => {
  controller.dispose();
  if (unsubscribeUpdates !== null) {
    unsubscribeUpdates();
    unsubscribeUpdates = null;
  }
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  window.removeEventListener("blur", handleWindowBlur);
});
</script>

<template>
  <div class="sj-app-backdrop" aria-hidden="true" />
  <main
    :inert="state.isLocked"
    :aria-hidden="state.isLocked || undefined"
    :class="[
      'relative z-10 mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-4 safe-top sm:px-5 md:max-w-3xl md:px-8 lg:max-w-5xl',
      state.session?.kind === 'ready' ? 'pb-28 md:pb-10' : 'safe-bottom',
      state.isLocked ? 'pointer-events-none blur-md select-none' : '',
    ]"
  >
    <div class="space-y-4 md:space-y-5">
      <div
        v-if="state.session?.kind === 'ready' && state.previewAsEarner"
        data-testid="earner-preview-banner"
        role="status"
        class="sticky top-[max(0.5rem,env(safe-area-inset-top))] z-30 space-y-2"
      >
        <div
          class="flex items-center justify-between gap-2 rounded-2xl border border-accent/40 bg-accent-soft/95 px-3.5 py-2.5 text-xs text-ink shadow-sm backdrop-blur-md"
        >
          <span class="flex min-w-0 items-center gap-2 font-semibold text-accent">
            <Eye class="h-4 w-4 shrink-0" />
            <span class="truncate">Viewing as {{ previewEarnerName }}</span>
          </span>
          <AppButton
            variant="secondary"
            size="sm"
            data-testid="exit-preview-button"
            @click="handleExitPreview"
          >
            Exit
          </AppButton>
        </div>

        <div
          v-if="state.previewNotice !== null"
          data-testid="preview-only-notice"
          role="status"
          aria-live="polite"
          class="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface-card/95 px-3.5 py-2 text-xs text-ink shadow-sm backdrop-blur-md"
        >
          <span class="font-medium text-ink-muted">{{ state.previewNotice }}</span>
          <button
            type="button"
            aria-label="Dismiss preview notice"
            data-testid="dismiss-preview-notice-button"
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-ink-subtle transition hover:bg-surface-muted hover:text-ink"
            @click="controller.dismissPreviewNotice()"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <header class="space-y-3 py-4 md:border-b md:border-border/60 md:py-5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-3">
            <div
              class="sj-brand-emblem flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-accent-soft text-accent shadow-sm"
            >
              <HeaderEmblem :emblem="state.resolvedTheme.headerEmblem" class="h-7 w-7" />
            </div>
            <h1 class="text-xl font-bold tracking-tight text-ink">Starjar</h1>
          </div>

          <div class="flex shrink-0 items-center gap-2">
            <button
              v-if="showJarSwitcher"
              type="button"
              data-testid="jar-switcher-pill"
              aria-label="Switch Jar"
              class="inline-flex h-10 max-w-44 items-center gap-1.5 rounded-2xl border border-border bg-surface-card px-3 text-xs font-semibold text-ink transition hover:border-accent md:max-w-60"
              @click="openSheet({ kind: 'jar_switcher' })"
            >
              <span class="truncate">{{ jarSwitcherLabel }}</span>
              <span
                v-if="otherJarsPendingCount > 0"
                class="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold text-accent-ink tabular-nums"
              >
                {{ otherJarsPendingCount }}
              </span>
              <ChevronDown class="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
            </button>

            <button
              v-if="state.session?.kind === 'ready'"
              type="button"
              aria-label="Settings"
              data-testid="settings-gear-button"
              :class="[
                'flex h-10 w-10 items-center justify-center rounded-2xl border transition',
                activeTab === 'settings'
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border bg-surface-card text-ink-subtle hover:text-ink',
              ]"
              @click="selectTab(activeTab === 'settings' ? lastContentTab : 'settings')"
            >
              <Settings class="h-5 w-5" />
            </button>
          </div>
        </div>

        <DevMemberSwitcher
          v-if="state.member !== null && state.member.devMode"
          :active-slot="state.member.slot"
          :busy="state.loading || state.busy || state.isOffline"
          @select="handleSwitchDevMember"
        />

        <div
          v-if="state.session?.kind === 'ready' && isArchivedJar"
          data-testid="archived-jar-banner"
          role="status"
          class="flex items-center justify-between gap-2 rounded-2xl border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs text-ink"
        >
          <span class="flex items-center gap-2 font-semibold text-warning">
            <Archive class="h-4 w-4 shrink-0" />
            <span>This Jar is archived and read-only</span>
          </span>
          <AppButton
            v-if="state.activeJarSummary?.role === 'owner' && !state.previewAsEarner"
            variant="ghost"
            size="sm"
            :disabled="state.busy || state.isOffline"
            @click="openJarMembersSheet"
          >
            Manage
          </AppButton>
        </div>

        <OfflineBanner
          v-if="state.isOffline"
          :cached-at="state.cachedAt"
          :pending-queue-count="state.pendingQueueCount"
        />

        <div
          v-if="showShellError"
          data-testid="shell-error-banner"
          role="alert"
          class="flex items-center justify-between gap-3 rounded-2xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span class="min-w-0 font-medium break-words">{{ state.errorMessage }}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-danger transition hover:bg-surface-card/70"
            @click="controller.clearError()"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          v-if="state.syncConflicts.length > 0"
          data-testid="sync-conflict-banner"
          role="alert"
          class="space-y-2.5 rounded-2xl border border-danger/40 bg-danger-soft px-3.5 py-3 text-xs text-ink"
        >
          <div class="flex items-center gap-2 font-semibold text-danger">
            <AlertTriangle class="h-4 w-4 shrink-0" />
            <span>
              Could not sync {{ state.syncConflicts.length }} offline
              {{ state.syncConflicts.length === 1 ? "change" : "changes" }}
            </span>
          </div>
          <ul class="space-y-2">
            <li
              v-for="conflict in state.syncConflicts"
              :key="conflict.id"
              data-testid="sync-conflict-item"
              class="space-y-2 rounded-xl border border-danger/25 bg-surface-card p-2.5"
            >
              <div class="space-y-0.5">
                <p class="font-semibold text-ink">{{ conflict.summary }}</p>
                <p class="text-[11px] text-danger">{{ conflict.errorMessage }}</p>
              </div>
              <div class="flex items-center gap-2">
                <AppButton
                  variant="secondary"
                  size="sm"
                  data-testid="sync-conflict-retry"
                  :disabled="state.replayingQueue || state.isOffline"
                  @click="controller.retrySyncConflict(conflict.id)"
                >
                  Retry
                </AppButton>
                <AppButton
                  variant="ghost"
                  size="sm"
                  data-testid="sync-conflict-dismiss"
                  :disabled="state.replayingQueue"
                  @click="controller.dismissSyncConflict(conflict.id)"
                >
                  Dismiss
                </AppButton>
              </div>
            </li>
          </ul>
        </div>

        <div
          v-if="updateAvailable"
          data-testid="sw-update-banner"
          role="status"
          class="flex items-center justify-between gap-3 rounded-2xl border border-accent/40 bg-accent-soft px-3.5 py-2.5 text-xs text-ink"
        >
          <span class="font-medium">Update ready</span>
          <button
            type="button"
            class="rounded-xl bg-accent px-3 py-1 font-semibold text-accent-ink transition hover:opacity-90"
            @click="handleApplyUpdate"
          >
            Reload
          </button>
        </div>
      </header>

      <div v-if="state.loading" class="mx-auto w-full max-w-md py-4 md:py-8">
        <AppCard>
          <p class="text-sm text-ink-muted">Loading household...</p>
        </AppCard>
      </div>

      <div
        v-else-if="state.member === null || state.session === null"
        class="mx-auto w-full max-w-md py-4 md:py-8"
      >
        <AppCard>
          <p class="text-sm text-danger">
            {{ state.errorMessage ?? "Could not load household." }}
          </p>
        </AppCard>
      </div>

      <div
        v-else-if="state.session.kind === 'uninitialized'"
        class="mx-auto w-full max-w-md py-2 md:py-6"
      >
        <OnboardingPage
          key="uninitialized"
          mode="uninitialized"
          :current-slot="state.member.slot"
          :show-ios-install-guide="state.showIosInstallGuide"
          :busy="state.busy || state.isOffline"
          :error-message="state.errorMessage"
          :qr-decoder="qrDecoder"
          @initialize="handleInitialize"
          @pair="handlePair"
        />
      </div>

      <div
        v-else-if="state.session.kind === 'no_jars'"
        class="mx-auto w-full max-w-md py-4 md:py-8"
      >
        <AppCard class="space-y-4">
          <div class="space-y-1">
            <h2 class="text-base font-semibold text-ink">No Jars yet</h2>
            <p class="text-xs leading-relaxed text-ink-subtle">
              <template v-if="canCreateJars">
                Create a Jar to track tasks, rules, and rewards.
              </template>
              <template v-else>
                Ask an Organizer to add you to a Jar and share its QR code or backup code.
              </template>
            </p>
          </div>
          <div v-if="canCreateJars || state.member.isAdmin === true" class="space-y-2">
            <AppButton
              v-if="canCreateJars"
              block
              data-testid="no-jars-new-jar-button"
              :disabled="state.busy || state.isOffline"
              @click="openCreateJarSheet"
            >
              <Plus class="mr-1.5 h-4 w-4" />
              New Jar
            </AppButton>
            <AppButton
              v-if="state.member.isAdmin === true"
              variant="secondary"
              block
              data-testid="no-jars-manage-members-button"
              :disabled="state.busy || state.isOffline"
              @click="openAdminMembersSheet"
            >
              Manage people
            </AppButton>
          </div>
        </AppCard>
      </div>

      <div
        v-else-if="state.session.kind === 'needs_pairing'"
        class="mx-auto w-full max-w-md py-2 md:py-6"
      >
        <OnboardingPage
          :key="`needs-pairing:${state.activeJarId}`"
          mode="needs_pairing"
          :current-slot="effectiveSlot"
          :household="state.session.household"
          :show-ios-install-guide="state.showIosInstallGuide"
          :busy="state.busy || state.isOffline"
          :error-message="state.errorMessage"
          :qr-decoder="qrDecoder"
          @initialize="handleInitialize"
          @pair="handlePair"
        />
      </div>

      <template v-else>
        <BottomTabBar :active-tab="activeTab" @select="selectTab($event)" />

        <div
          class="space-y-4 lg:grid lg:grid-cols-[minmax(19rem,22rem)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0"
        >
          <div class="lg:sticky lg:top-6">
            <BalanceHeader
              :current-slot="displaySlot"
              :jar-role="state.previewAsEarner ? 'earner' : state.activeJarSummary?.role"
              :current-member-email="state.member.email"
              :household="state.session.household"
              :profile="state.session.profile"
              :live-connected="state.liveConnected"
              :offline="state.isOffline"
              :read-only="isArchivedJar"
              :pinned-goal="pinnedGoal"
              :emblem="state.resolvedTheme.headerEmblem"
              :mode="state.resolvedTheme.mode"
              @open-adjust="openSheet({ kind: 'adjust', initialKind: $event })"
              @open-goal="selectTab('rewards')"
            />
          </div>

          <div :key="activeTab" class="sj-tab-panel min-w-0 space-y-4">
            <QuestsPage
              v-if="activeTab === 'tasks'"
              :current-slot="displaySlot"
              :current-member-id="state.member.memberId ?? state.member.slot"
              :household="state.session.household"
              :profile="state.session.profile"
              :items="state.questItems"
              :makeups="state.makeupItems"
              :activity-items="state.activityItems"
              :loading="state.loadingQuests || state.loadingMakeups"
              :busy="state.busy || isArchivedJar"
              :offline="state.isOffline || isArchivedJar"
              @open-create="openSheet({ kind: 'quest_form', editing: null })"
              @open-edit="openSheet({ kind: 'quest_form', editing: $event })"
              @archive="handleArchiveQuest"
              @complete="controller.completeQuest($event, '')"
              @open-complete="openSheet({ kind: 'quest_action', mode: 'complete', item: $event })"
              @approve="controller.approveQuest($event)"
              @open-approve-note="
                openSheet({ kind: 'quest_action', mode: 'approve', item: $event })
              "
              @open-reject="openSheet({ kind: 'quest_action', mode: 'reject', item: $event })"
              @open-create-makeup="openSheet({ kind: 'makeup_form' })"
              @submit-makeup-done="controller.submitMakeupDone($event)"
              @open-makeup-done-note="
                openSheet({ kind: 'makeup_action', mode: 'done', item: $event })
              "
              @sign-off-makeup="controller.signOffMakeup($event)"
              @open-send-back-makeup="
                openSheet({ kind: 'makeup_action', mode: 'send_back', item: $event })
              "
              @react="controller.reactToActivity($event.entryId, $event.reaction)"
            />

            <RulesPage
              v-else-if="activeTab === 'rules'"
              :current-slot="displaySlot"
              :household="state.session.household"
              :profile="state.session.profile"
              :items="state.ruleItems"
              :loading="state.loadingRules"
              :busy="state.busy || isArchivedJar"
              :offline="state.isOffline || isArchivedJar"
              @open-create="openSheet({ kind: 'rule_form', editing: null })"
              @open-edit="openSheet({ kind: 'rule_form', editing: $event })"
              @delete="handleDeleteRule"
              @bonus="controller.recordRuleBonus($event)"
              @open-slip="openSheet({ kind: 'rule_slip', item: $event })"
            />

            <ShopPage
              v-else-if="activeTab === 'rewards'"
              :current-slot="displaySlot"
              :household="state.session.household"
              :profile="state.session.profile"
              :rewards="displayedRewards"
              :redemptions="state.redemptionItems"
              :loading="state.loadingShop"
              :busy="state.busy || isArchivedJar"
              :offline="state.isOffline || isArchivedJar"
              @open-create-reward="openSheet({ kind: 'reward_form', editing: null })"
              @open-edit-reward="openSheet({ kind: 'reward_form', editing: $event })"
              @redeem-reward="controller.redeemReward($event)"
              @pin-goal="controller.pinGoalReward($event)"
              @open-resolve-redemption="
                openSheet({ kind: 'redemption_resolve', mode: $event.mode, item: $event.item })
              "
            />

            <ActivityPage
              v-else-if="activeTab === 'history'"
              :current-slot="displaySlot"
              :household="state.session.household"
              :items="state.activityItems"
              :has-more="state.activityHasMore && !state.isOffline"
              :loading="state.loadingActivity"
              :busy="state.busy"
              :offline="state.isOffline"
              :read-only="isArchivedJar"
              :profile="state.session.profile"
              :weekly-recap="state.weeklyRecap"
              :jar-members="state.activeJarSummary?.members"
              :instance-members="state.instanceMembers"
              :current-member-id="state.member.memberId ?? state.member.slot"
              :current-member-email="state.member.email"
              @refresh="controller.refreshActivity()"
              @load-more="controller.loadMoreActivity()"
              @reverse-adjustment="controller.reverseAdjustment($event)"
              @react="controller.reactToActivity($event.entryId, $event.reaction)"
            />

            <ProfileSettingsPage
              v-else
              :key="`${state.member.memberId ?? state.member.slot}:${state.activeJarId}:${state.previewAsEarner ? 'preview' : 'live'}`"
              :current-slot="displaySlot"
              :household="state.session.household"
              :profile="state.session.profile"
              :jar-summary="state.previewAsEarner ? null : state.activeJarSummary"
              :jars="state.jars"
              :is-admin="state.member.isAdmin === true && !state.previewAsEarner"
              :active-members-count="activeInstanceMembersCount"
              :read-only="isArchivedJar"
              :theme="state.theme"
              :active-theme-selection="state.activeThemeSelection"
              :local-custom-themes="state.localCustomThemes"
              :shared-custom-themes="state.sharedCustomThemes"
              :privacy-lock-config="state.privacyLockConfig"
              :privacy-lock-busy="state.privacyLockBusy"
              :initially-show-pairing="
                state.justInitialized && !initialPairingDismissed && !state.previewAsEarner
              "
              :busy="state.busy"
              :offline="state.isOffline"
              :error-message="state.errorMessage"
              :saved-notice="state.savedNotice"
              @back="selectTab(lastContentTab)"
              @save-profile="controller.updateProfile($event)"
              @toggle-pause="controller.setPauseMode($event)"
              @enter-preview="handleEnterPreview"
              @open-role-swap="openSheet({ kind: 'role_swap' })"
              @open-jar-members="openJarMembersSheet"
              @open-admin-members="openAdminMembersSheet"
              @export-data="handleExportData"
              @update-theme="controller.selectBuiltInTheme($event)"
              @select-custom-theme="controller.selectCustomTheme($event.scope, $event.themeId)"
              @open-new-theme="openSheet({ kind: 'theme_editor', editing: null, remixing: null })"
              @open-edit-theme="
                openSheet({ kind: 'theme_editor', editing: $event, remixing: null })
              "
              @open-remix-theme="
                openSheet({ kind: 'theme_editor', editing: null, remixing: $event })
              "
              @delete-custom-theme="handleDeleteCustomTheme($event)"
              @enable-pin="controller.enablePin($event.pin, $event.blurOnBackground)"
              @disable-pin="controller.disablePin()"
              @toggle-blur="controller.setBlurOnBackground($event)"
              @lock-now="controller.lockNow()"
              @open-diagnostics="openSheet({ kind: 'diagnostics' })"
              @dismiss-pairing="initialPairingDismissed = true"
            />
          </div>
        </div>

        <QuickAdjustSheet
          v-if="activeSheet?.kind === 'adjust'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :initial-kind="activeSheet.initialKind"
          :current-balance="state.session.household.balance"
          :profile="state.session.profile"
          :busy="state.busy"
          :offline="state.isOffline"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('adjust', $event)"
          @submit="handleAdjustPoints"
          @save-presets="controller.saveQuickNotes($event)"
        />

        <RoleSwapSheet
          v-else-if="activeSheet?.kind === 'role_swap'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :household="state.session.household"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('role_swap', $event)"
          @confirm="handleSwapRoles"
        />

        <DiagnosticsSheet
          v-else-if="activeSheet?.kind === 'diagnostics'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :app-version="state.appVersion"
          :live-connected="state.liveConnected"
          :is-offline="state.isOffline"
          :pending-queue-count="state.pendingQueueCount"
          :conflict-count="state.syncConflicts.length"
          :cached-at="state.cachedAt"
          :busy="state.busy || state.replayingQueue"
          @update:open="handleSheetOpenChange('diagnostics', $event)"
          @clear-cache-and-reload="controller.clearCacheAndReload()"
        />

        <QuestFormSheet
          v-else-if="activeSheet?.kind === 'quest_form'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :editing-item="activeSheet.editing"
          :profile="state.session.profile"
          :timezone="state.session.household.timezone"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('quest_form', $event)"
          @submit="handleSaveQuest"
          @archive="handleArchiveQuest"
        />

        <QuestActionSheet
          v-else-if="activeSheet?.kind === 'quest_action'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :mode="activeSheet.mode"
          :item="activeSheet.item"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('quest_action', $event)"
          @confirm="handleQuestActionConfirm"
        />

        <RuleFormSheet
          v-else-if="activeSheet?.kind === 'rule_form'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :editing-item="activeSheet.editing"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('rule_form', $event)"
          @submit="handleSaveRule"
          @delete="handleDeleteRule"
        />

        <RuleSlipSheet
          v-else-if="activeSheet?.kind === 'rule_slip'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :item="activeSheet.item"
          :profile="state.session.profile"
          :busy="state.busy"
          :offline="state.isOffline"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('rule_slip', $event)"
          @submit="handleRecordRuleSlip"
        />

        <MakeupFormSheet
          v-else-if="activeSheet?.kind === 'makeup_form'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('makeup_form', $event)"
          @submit="handleCreateMakeup"
        />

        <MakeupActionSheet
          v-else-if="activeSheet?.kind === 'makeup_action'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :mode="activeSheet.mode"
          :item="activeSheet.item"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('makeup_action', $event)"
          @confirm="handleMakeupActionConfirm"
        />

        <RewardFormSheet
          v-else-if="activeSheet?.kind === 'reward_form'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :editing-item="activeSheet.editing"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('reward_form', $event)"
          @submit="handleSaveReward"
        />

        <RedemptionResolveSheet
          v-else-if="activeSheet?.kind === 'redemption_resolve'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :mode="activeSheet.mode"
          :item="activeSheet.item"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('redemption_resolve', $event)"
          @confirm="handleResolveRedemption"
        />

        <ThemeEditorSheet
          v-else-if="activeSheet?.kind === 'theme_editor'"
          :key="activeSheet.key"
          :open="!state.isLocked"
          :editing-theme="activeSheet.editing"
          :remixing-theme="activeSheet.remixing"
          :initial-mode="state.resolvedTheme.mode"
          :profile="state.session.profile"
          :busy="state.busy"
          :offline="state.isOffline"
          :read-only="isArchivedJar"
          :error-message="state.errorMessage"
          @update:open="handleSheetOpenChange('theme_editor', $event)"
          @save="handleSaveCustomTheme"
          @delete="handleDeleteCustomTheme"
        />
      </template>

      <JarSwitcherSheet
        v-if="activeSheet?.kind === 'jar_switcher' && state.member !== null"
        :key="activeSheet.key"
        :open="!state.isLocked"
        :jars="state.jars"
        :active-jar-id="state.activeJarId"
        :can-create-jars="canCreateJars && !state.previewAsEarner"
        :busy="state.busy"
        :offline="state.isOffline"
        @update:open="handleSheetOpenChange('jar_switcher', $event)"
        @select="handleSelectJar"
        @open-create="openCreateJarSheet"
      />

      <CreateJarSheet
        v-else-if="activeSheet?.kind === 'create_jar' && state.member !== null"
        :key="activeSheet.key"
        :open="!state.isLocked"
        :current-member-id="state.member.memberId ?? state.member.slot"
        :instance-members="state.instanceMembers"
        :copyable-jars="copyableJars"
        :busy="state.busy"
        :error-message="state.errorMessage"
        :created="activeSheet.created"
        @update:open="handleSheetOpenChange('create_jar', $event)"
        @submit="handleCreateJar"
        @done="closeActiveSheet"
      />

      <JarMembersSheet
        v-else-if="activeSheet?.kind === 'jar_members' && state.activeJarSummary !== null"
        :key="activeSheet.key"
        :open="!state.isLocked"
        :jar-summary="state.activeJarSummary"
        :instance-members="state.instanceMembers"
        :busy="state.busy"
        :offline="state.isOffline"
        :error-message="state.errorMessage"
        :add-co-organizer="(payload) => controller.addCoOrganizer(state.activeJarId, payload)"
        @update:open="handleSheetOpenChange('jar_members', $event)"
        @remove-co-organizer="controller.removeCoOrganizer(state.activeJarId, $event)"
        @toggle-archive="controller.setJarArchived(state.activeJarId, $event)"
        @delete-jar="handleDeleteActiveJar"
      />

      <AdminMembersSheet
        v-else-if="activeSheet?.kind === 'admin_members' && state.member !== null"
        :key="activeSheet.key"
        :open="!state.isLocked"
        :current-member-id="state.member.memberId ?? state.member.slot"
        :members="state.instanceMembers"
        :loading="state.loadingMembers"
        :busy="state.busy"
        :offline="state.isOffline"
        :error-message="state.errorMessage"
        :saved-notice="state.savedNotice"
        :invite-member="(payload) => controller.inviteInstanceMember(payload)"
        @update:open="handleSheetOpenChange('admin_members', $event)"
        @toggle-can-create-jars="
          controller.setMemberCanCreateJars($event.memberId, $event.canCreateJars)
        "
        @revoke="controller.revokeInstanceMember($event)"
      />
    </div>

    <div
      v-if="showUndoToast"
      :key="state.undoableAdjustment?.entryId"
      data-testid="undo-adjustment-toast"
      role="status"
      aria-live="polite"
      class="sj-toast-enter pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-md px-4 sm:px-5 md:right-6 md:bottom-6 md:left-auto md:mx-0 md:w-96 md:max-w-none md:px-0"
    >
      <div
        class="pointer-events-auto overflow-hidden rounded-2xl border border-border bg-surface-card shadow-lg"
      >
        <div class="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <p class="min-w-0 truncate text-xs font-medium text-ink">
            {{ undoToastLabel }}
          </p>
          <div class="flex shrink-0 items-center gap-1.5">
            <AppButton
              variant="secondary"
              size="sm"
              data-testid="undo-adjustment-button"
              :disabled="state.busy || state.isOffline || isArchivedJar"
              @click="controller.undoLastAdjustment()"
            >
              <RotateCcw class="mr-1 h-3.5 w-3.5" />
              Undo
            </AppButton>
            <button
              type="button"
              aria-label="Dismiss undo notice"
              data-testid="dismiss-undo-toast-button"
              class="flex h-8 w-8 items-center justify-center rounded-xl text-ink-subtle transition hover:bg-surface-muted hover:text-ink"
              @click="controller.dismissUndoToast()"
            >
              <X class="h-4 w-4" />
            </button>
          </div>
        </div>
        <div class="h-1 w-full bg-surface-muted">
          <div
            class="h-full w-full animate-undo-countdown bg-accent"
            @animationend="handleUndoToastAnimationEnd"
          />
        </div>
      </div>
    </div>

    <footer v-if="state.session?.kind !== 'ready'" class="py-4 text-center text-xs text-ink-subtle">
      Private household tasks, rules, and rewards
    </footer>
  </main>

  <PrivacyLockOverlay
    v-if="state.isLocked"
    :pin-required="state.privacyLockConfig.pinEnabled"
    :verifying="state.verifyingPin"
    :error-message="state.lockError"
    @submit-pin="controller.verifyPin($event)"
    @dismiss-blur="controller.dismissBlur()"
  />
</template>
