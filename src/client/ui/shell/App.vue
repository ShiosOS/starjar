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
import {
  earnerDisplayName,
  type HouseholdProfile,
} from "../../../shared/domain/household/household";
import { otherMemberSlot, type MemberSlot } from "../../../shared/domain/household/member-slot";
import { actorSlotForJarRole, isJarOrganizerRole } from "../../../shared/domain/jars/jar";
import type { AppController } from "../../application/controller-types";
import type { BrowserPushPort, DecryptedRewardItem, QrDecoderPort } from "../../application/ports";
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
import type { ActiveSheet, ActiveSheetInput } from "./active-sheet";
import AppSheetHost from "./AppSheetHost.vue";

const PrivacyLockOverlay = defineAsyncComponent(
  () => import("../components/PrivacyLockOverlay.vue"),
);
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
  demoMode?: boolean;
  onResetDemo?: () => Promise<void>;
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

function handleNavigateTab(tab: AppTab): void {
  if (tab !== "settings") {
    lastContentTab.value = tab;
  }
  activeTab.value = tab;
  scrollToTop();
}

function handleCreatedJar(): void {
  lastContentTab.value = "tasks";
  activeTab.value = "tasks";
  sheetNonce += 1;
  activeSheet.value = { kind: "create_jar", created: true, key: sheetNonce };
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

async function handleSwitchDevMember(slot: MemberSlot): Promise<void> {
  closeActiveSheet();
  await controller.switchDevMember(slot);
}

async function handleResetDemo(): Promise<void> {
  if (props.onResetDemo === undefined) {
    return;
  }
  closeActiveSheet();
  lastContentTab.value = "tasks";
  activeTab.value = "tasks";
  await props.onResetDemo();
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
  <div class="sj-app-backdrop" aria-hidden="true">
    <div class="sj-app-backdrop-detail" />
  </div>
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
          class="flex items-center justify-between gap-2 rounded-md border border-accent/40 bg-accent-soft/95 px-3.5 py-2.5 text-xs text-ink backdrop-blur-md"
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
          class="flex items-center justify-between gap-2 rounded-md border border-border bg-surface-card/95 px-3.5 py-2 text-xs text-ink backdrop-blur-md"
        >
          <span class="font-medium text-ink-muted">{{ state.previewNotice }}</span>
          <button
            type="button"
            aria-label="Dismiss preview notice"
            data-testid="dismiss-preview-notice-button"
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded text-ink-subtle transition hover:bg-surface-muted hover:text-ink"
            @click="controller.dismissPreviewNotice()"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <header class="space-y-3 border-b border-border py-3.5 md:border-b-0 md:py-5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2.5">
            <HeaderEmblem
              :emblem="state.resolvedTheme.headerEmblem"
              class="sj-brand-emblem h-5 w-5 shrink-0 text-accent"
            />
            <h1 class="text-xl font-semibold tracking-tight text-ink">Starjar</h1>
          </div>

          <div class="flex shrink-0 items-center gap-2">
            <button
              v-if="showJarSwitcher"
              type="button"
              data-testid="jar-switcher-pill"
              aria-label="Switch Jar"
              class="inline-flex h-9 max-w-44 items-center gap-1.5 rounded-md border border-border bg-surface-card px-2.5 text-xs font-medium text-ink transition hover:border-accent md:max-w-60"
              @click="openSheet({ kind: 'jar_switcher' })"
            >
              <span class="truncate">{{ jarSwitcherLabel }}</span>
              <span
                v-if="otherJarsPendingCount > 0"
                class="rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-ink tabular-nums"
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
                'flex h-9 w-9 items-center justify-center rounded-md border transition',
                activeTab === 'settings'
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-transparent text-ink-subtle hover:border-border hover:bg-surface-card hover:text-ink',
              ]"
              @click="selectTab(activeTab === 'settings' ? lastContentTab : 'settings')"
            >
              <Settings class="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        <DevMemberSwitcher
          v-if="state.member !== null && state.member.devMode"
          :active-slot="state.member.slot"
          :busy="state.loading || state.busy || state.isOffline"
          :demo-mode="props.demoMode === true"
          @select="handleSwitchDevMember"
          @reset="handleResetDemo"
        />

        <div
          v-if="state.session?.kind === 'ready' && isArchivedJar"
          data-testid="archived-jar-banner"
          role="status"
          class="flex items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs text-ink"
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
          class="flex items-center justify-between gap-3 rounded-md border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span class="min-w-0 font-medium break-words">{{ state.errorMessage }}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded text-danger transition hover:bg-surface-card/70"
            @click="controller.clearError()"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          v-if="state.syncConflicts.length > 0"
          data-testid="sync-conflict-banner"
          role="alert"
          class="space-y-2.5 rounded-md border border-danger/40 bg-danger-soft px-3.5 py-3 text-xs text-ink"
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
              class="space-y-2 rounded-md border border-danger/25 bg-surface-card p-2.5"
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
          class="flex items-center justify-between gap-3 rounded-md border border-accent/40 bg-accent-soft px-3.5 py-2.5 text-xs text-ink"
        >
          <span class="font-medium">Update ready</span>
          <button
            type="button"
            class="rounded bg-accent px-3 py-1 font-semibold text-accent-ink transition hover:opacity-90"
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
          class="space-y-5 lg:grid lg:grid-cols-[minmax(20rem,22.5rem)_minmax(0,1fr)] lg:items-start lg:gap-10 lg:space-y-0"
        >
          <div class="lg:sticky lg:top-6 lg:border-r lg:border-border lg:pr-9">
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
              :balance-change="state.balanceChange"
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
              :activity-items="state.activityItems"
              :loading="state.loadingQuests"
              :busy="state.busy || isArchivedJar"
              :offline="state.isOffline || isArchivedJar"
              @open-create="openSheet({ kind: 'quest_form', editing: null })"
              @open-edit="openSheet({ kind: 'quest_form', editing: $event })"
              @archive="controller.archiveQuest($event)"
              @complete="controller.completeQuest($event, '')"
              @open-complete="openSheet({ kind: 'quest_action', mode: 'complete', item: $event })"
              @approve="controller.approveQuest($event)"
              @open-approve-note="
                openSheet({ kind: 'quest_action', mode: 'approve', item: $event })
              "
              @open-reject="openSheet({ kind: 'quest_action', mode: 'reject', item: $event })"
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
              @delete="controller.deleteHouseRule($event)"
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
              @delete-custom-theme="controller.deleteCustomTheme($event.scope, $event.themeId)"
              @enable-pin="controller.enablePin($event.pin, $event.blurOnBackground)"
              @disable-pin="controller.disablePin()"
              @toggle-blur="controller.setBlurOnBackground($event)"
              @lock-now="controller.lockNow()"
              @open-diagnostics="openSheet({ kind: 'diagnostics' })"
              @dismiss-pairing="initialPairingDismissed = true"
            />
          </div>
        </div>
      </template>

      <AppSheetHost
        :controller="controller"
        :state="state"
        :active-sheet="activeSheet"
        :can-create-jars="canCreateJars"
        :copyable-jars="copyableJars"
        :is-archived-jar="isArchivedJar"
        @close="closeActiveSheet"
        @open-create-jar="openCreateJarSheet"
        @created-jar="handleCreatedJar"
        @navigate-tab="handleNavigateTab"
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
        class="pointer-events-auto overflow-hidden rounded-md border border-border bg-surface-card shadow-sm"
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
              <RotateCcw class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Undo
            </AppButton>
            <button
              type="button"
              aria-label="Dismiss undo notice"
              data-testid="dismiss-undo-toast-button"
              class="flex h-8 w-8 items-center justify-center rounded text-ink-subtle transition hover:bg-surface-muted hover:text-ink"
              @click="controller.dismissUndoToast()"
            >
              <X class="h-4 w-4" />
            </button>
          </div>
        </div>
        <div class="h-[2px] w-full bg-surface-muted">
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
