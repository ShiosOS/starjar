<script setup lang="ts">
import { Settings, Sparkles } from "@lucide/vue";
import { onMounted, onUnmounted, ref } from "vue";
import type { PointAdjustmentKind } from "../../../shared/domain/activity/activity-entry";
import type {
  HouseholdProfile,
  RoleSwapBalanceMode,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import type { AppController } from "../../application/app-controller";
import type {
  BrowserPushPort,
  DecryptedQuestItem,
  DecryptedRedemptionItem,
  DecryptedRewardItem,
  QrDecoderPort,
  QuestDraftInput,
  RewardDraftInput,
} from "../../application/ports";
import BalanceHeader from "../components/BalanceHeader.vue";
import BottomTabBar from "../components/BottomTabBar.vue";
import DevMemberSwitcher from "../components/DevMemberSwitcher.vue";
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
import RulesPage from "../pages/RulesPage.vue";
import ShopPage from "../pages/ShopPage.vue";
import { provideAppController } from "../stores/use-app";

const props = defineProps<{
  controller: AppController;
  browserPush: BrowserPushPort;
  qrDecoder: QrDecoderPort;
}>();

const { controller, state } = provideAppController({
  controller: props.controller,
  browserPush: props.browserPush,
  qrDecoder: props.qrDecoder,
});

const activeTab = ref<AppTab>("tasks");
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
const questActionMode = ref<"complete" | "approve" | "reject">("complete");
const questActionItem = ref<DecryptedQuestItem | null>(null);
const rewardSheetOpen = ref(false);
const rewardSheetKey = ref(0);
const editingReward = ref<DecryptedRewardItem | null>(null);
const resolveSheetOpen = ref(false);
const resolveSheetKey = ref(0);
const resolveSheetMode = ref<"fulfill" | "refund">("fulfill");
const resolveSheetItem = ref<DecryptedRedemptionItem | null>(null);

function closeAllSheets(): void {
  adjustSheetOpen.value = false;
  roleSwapSheetOpen.value = false;
  questSheetOpen.value = false;
  questActionSheetOpen.value = false;
  rewardSheetOpen.value = false;
  resolveSheetOpen.value = false;
}

async function handleSwitchDevMember(slot: MemberSlot): Promise<void> {
  closeAllSheets();
  await controller.switchDevMember(slot);
}

async function handleInitialize(payload: {
  assignerSlot: MemberSlot;
  profile: HouseholdProfile;
}): Promise<void> {
  const ok = await controller.initializeHousehold(payload.assignerSlot, payload.profile);
  if (ok) {
    activeTab.value = "settings";
  }
}

async function handlePair(rawInput: string): Promise<void> {
  const ok = await controller.pairWithKeyInput(rawInput);
  if (ok) {
    activeTab.value = "tasks";
  }
}

function openAdjustSheet(kind: PointAdjustmentKind): void {
  controller.clearError();
  adjustSheetKind.value = kind;
  adjustSheetKey.value += 1;
  adjustSheetOpen.value = true;
}

async function handleAdjustPoints(payload: {
  kind: PointAdjustmentKind;
  amount: number;
  note: string;
}): Promise<void> {
  const ok = await controller.adjustPoints(payload);
  if (ok) {
    adjustSheetOpen.value = false;
    activeTab.value = "history";
  }
}

function openRoleSwapSheet(): void {
  controller.clearError();
  roleSwapSheetKey.value += 1;
  roleSwapSheetOpen.value = true;
}

async function handleSwapRoles(balanceMode: RoleSwapBalanceMode): Promise<void> {
  const ok = await controller.swapRoles(balanceMode);
  if (ok) {
    roleSwapSheetOpen.value = false;
    activeTab.value = "history";
  }
}

function openCreateQuestSheet(): void {
  controller.clearError();
  editingQuest.value = null;
  questSheetKey.value += 1;
  questSheetOpen.value = true;
}

function openEditQuestSheet(item: DecryptedQuestItem): void {
  controller.clearError();
  editingQuest.value = item;
  questSheetKey.value += 1;
  questSheetOpen.value = true;
}

async function handleSaveQuest(payload: {
  questId: string | null;
  draft: QuestDraftInput;
}): Promise<void> {
  const ok = await controller.saveQuest(payload.questId, payload.draft);
  if (ok) {
    questSheetOpen.value = false;
  }
}

async function handleArchiveQuest(questId: string): Promise<void> {
  const ok = await controller.archiveQuest(questId);
  if (ok) {
    questSheetOpen.value = false;
  }
}

function openCompleteQuestSheet(item: DecryptedQuestItem): void {
  controller.clearError();
  questActionMode.value = "complete";
  questActionItem.value = item;
  questActionSheetKey.value += 1;
  questActionSheetOpen.value = true;
}

function openApproveQuestSheet(item: DecryptedQuestItem): void {
  controller.clearError();
  questActionMode.value = "approve";
  questActionItem.value = item;
  questActionSheetKey.value += 1;
  questActionSheetOpen.value = true;
}

function openRejectQuestSheet(item: DecryptedQuestItem): void {
  controller.clearError();
  questActionMode.value = "reject";
  questActionItem.value = item;
  questActionSheetKey.value += 1;
  questActionSheetOpen.value = true;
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
  if (ok) {
    questActionSheetOpen.value = false;
  }
}

function openCreateRewardSheet(): void {
  controller.clearError();
  editingReward.value = null;
  rewardSheetKey.value += 1;
  rewardSheetOpen.value = true;
}

function openEditRewardSheet(item: DecryptedRewardItem): void {
  controller.clearError();
  editingReward.value = item;
  rewardSheetKey.value += 1;
  rewardSheetOpen.value = true;
}

async function handleSaveReward(payload: {
  rewardId: string | null;
  draft: RewardDraftInput;
}): Promise<void> {
  const ok = await controller.saveReward(payload.rewardId, payload.draft);
  if (ok) {
    rewardSheetOpen.value = false;
  }
}

function openResolveRedemptionSheet(payload: {
  mode: "fulfill" | "refund";
  item: DecryptedRedemptionItem;
}): void {
  controller.clearError();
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
  const ok =
    payload.mode === "fulfill"
      ? await controller.fulfillRedemption(payload.item, payload.note)
      : await controller.refundRedemption(payload.item, payload.note);
  if (ok) {
    resolveSheetOpen.value = false;
  }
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
  void controller.start();
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("blur", handleWindowBlur);
});

onUnmounted(() => {
  controller.dispose();
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  window.removeEventListener("blur", handleWindowBlur);
});
</script>

<template>
  <main
    :class="[
      'mx-auto flex min-h-dvh max-w-md flex-col justify-between px-5 safe-top',
      state.session?.kind === 'ready' ? 'pb-24' : 'safe-bottom',
      state.isLocked ? 'pointer-events-none blur-md select-none' : '',
    ]"
  >
    <div class="space-y-4">
      <header class="space-y-3 py-4">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-2xl bg-accent-soft text-warning shadow-md"
            >
              <Sparkles class="h-5 w-5" />
            </div>
            <h1 class="text-lg font-semibold tracking-tight text-ink">Starjar</h1>
          </div>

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
            @click="activeTab = activeTab === 'settings' ? 'tasks' : 'settings'"
          >
            <Settings class="h-5 w-5" />
          </button>
        </div>

        <DevMemberSwitcher
          v-if="state.member !== null && state.member.devMode"
          :active-slot="state.member.slot"
          :busy="state.loading || state.busy || state.isOffline"
          @select="handleSwitchDevMember"
        />

        <OfflineBanner v-if="state.isOffline" :cached-at="state.cachedAt" />
      </header>

      <AppCard v-if="state.loading">
        <p class="text-sm text-ink-muted">Loading your household...</p>
      </AppCard>

      <AppCard v-else-if="state.member === null || state.session === null">
        <p class="text-sm text-danger">{{ state.errorMessage ?? "Unable to reach household." }}</p>
      </AppCard>

      <OnboardingPage
        v-else-if="state.session.kind === 'uninitialized'"
        mode="uninitialized"
        :current-slot="state.member.slot"
        :show-ios-install-guide="state.showIosInstallGuide"
        :busy="state.busy || state.isOffline"
        :error-message="state.errorMessage"
        :qr-decoder="qrDecoder"
        @initialize="handleInitialize"
        @pair="handlePair"
      />

      <OnboardingPage
        v-else-if="state.session.kind === 'needs_pairing'"
        mode="needs_pairing"
        :current-slot="state.member.slot"
        :household="state.session.household"
        :show-ios-install-guide="state.showIosInstallGuide"
        :busy="state.busy || state.isOffline"
        :error-message="state.errorMessage"
        :qr-decoder="qrDecoder"
        @initialize="handleInitialize"
        @pair="handlePair"
      />

      <template v-else>
        <BalanceHeader
          :current-slot="state.member.slot"
          :household="state.session.household"
          :profile="state.session.profile"
          :live-connected="state.liveConnected"
          :offline="state.isOffline"
          @open-adjust="openAdjustSheet"
        />

        <QuestsPage
          v-if="activeTab === 'tasks'"
          :current-slot="state.member.slot"
          :household="state.session.household"
          :profile="state.session.profile"
          :items="state.questItems"
          :loading="state.loadingQuests"
          :busy="state.busy || state.isOffline"
          @open-create="openCreateQuestSheet"
          @open-edit="openEditQuestSheet"
          @archive="handleArchiveQuest"
          @open-complete="openCompleteQuestSheet"
          @approve="controller.approveQuest($event)"
          @open-approve-note="openApproveQuestSheet"
          @open-reject="openRejectQuestSheet"
        />

        <RulesPage v-else-if="activeTab === 'rules'" />

        <ShopPage
          v-else-if="activeTab === 'rewards'"
          :current-slot="state.member.slot"
          :household="state.session.household"
          :profile="state.session.profile"
          :rewards="state.rewardItems"
          :redemptions="state.redemptionItems"
          :loading="state.loadingShop"
          :busy="state.busy || state.isOffline"
          @open-create-reward="openCreateRewardSheet"
          @open-edit-reward="openEditRewardSheet"
          @redeem-reward="controller.redeemReward($event)"
          @open-resolve-redemption="openResolveRedemptionSheet"
        />

        <ActivityPage
          v-else-if="activeTab === 'history'"
          :items="state.activityItems"
          :has-more="state.activityHasMore && !state.isOffline"
          :loading="state.loadingActivity"
          :profile="state.session.profile"
          @refresh="controller.refreshActivity()"
          @load-more="controller.loadMoreActivity()"
        />

        <ProfileSettingsPage
          v-else
          :key="state.member.slot"
          :current-slot="state.member.slot"
          :household="state.session.household"
          :profile="state.session.profile"
          :theme="state.theme"
          :privacy-lock-config="state.privacyLockConfig"
          :privacy-lock-busy="state.privacyLockBusy"
          :initially-show-pairing="state.justInitialized"
          :busy="state.busy || state.isOffline"
          :error-message="state.errorMessage"
          :saved-notice="state.savedNotice"
          @save-profile="controller.updateProfile($event)"
          @open-role-swap="openRoleSwapSheet"
          @update-theme="controller.updateTheme($event)"
          @enable-pin="controller.enablePin($event.pin, $event.blurOnBackground)"
          @disable-pin="controller.disablePin()"
          @toggle-blur="controller.setBlurOnBackground($event)"
          @lock-now="controller.lockNow()"
        />

        <QuickAdjustSheet
          :key="adjustSheetKey"
          :open="adjustSheetOpen"
          :initial-kind="adjustSheetKind"
          :current-balance="state.session.household.balance"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="adjustSheetOpen = $event"
          @submit="handleAdjustPoints"
          @save-presets="controller.saveQuickNotes($event)"
        />

        <RoleSwapSheet
          :key="roleSwapSheetKey"
          :open="roleSwapSheetOpen"
          :household="state.session.household"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="roleSwapSheetOpen = $event"
          @confirm="handleSwapRoles"
        />

        <QuestFormSheet
          :key="questSheetKey"
          :open="questSheetOpen"
          :editing-item="editingQuest"
          :profile="state.session.profile"
          :timezone="state.session.household.timezone"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="questSheetOpen = $event"
          @submit="handleSaveQuest"
          @archive="handleArchiveQuest"
        />

        <QuestActionSheet
          :key="questActionSheetKey"
          :open="questActionSheetOpen"
          :mode="questActionMode"
          :item="questActionItem"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="questActionSheetOpen = $event"
          @confirm="handleQuestActionConfirm"
        />

        <RewardFormSheet
          :key="rewardSheetKey"
          :open="rewardSheetOpen"
          :editing-item="editingReward"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="rewardSheetOpen = $event"
          @submit="handleSaveReward"
        />

        <RedemptionResolveSheet
          :key="resolveSheetKey"
          :open="resolveSheetOpen"
          :mode="resolveSheetMode"
          :item="resolveSheetItem"
          :profile="state.session.profile"
          :busy="state.busy"
          :error-message="state.errorMessage"
          @update:open="resolveSheetOpen = $event"
          @confirm="handleResolveRedemption"
        />
      </template>
    </div>

    <BottomTabBar
      v-if="state.session?.kind === 'ready'"
      :active-tab="activeTab"
      @select="activeTab = $event"
    />

    <footer v-else class="py-4 text-center text-xs text-ink-subtle">
      Private household points &amp; rewards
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
