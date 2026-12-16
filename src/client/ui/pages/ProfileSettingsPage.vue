<script setup lang="ts">
import {
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  ChevronRight,
  Download,
  Eye,
  KeyRound,
  Lock,
  Pause,
  ScrollText,
  Shield,
  SlidersHorizontal,
  Users,
  Wrench,
} from "@lucide/vue";
import { computed, ref } from "vue";
import type {
  ActiveThemeSelection,
  CustomThemeScope,
  PrivacyLockConfig,
  SavedCustomTheme,
  ThemePreference,
} from "../../../shared/domain/device/device-preferences";
import {
  assignerDisplayName,
  earnerDisplayName,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import { canSwapJarRoles } from "../../../shared/domain/jars/jar";
import type { DecryptedJarSummaryItem } from "../../application/ports";
import AppearanceCard from "../components/AppearanceCard.vue";
import HouseholdProfileFields from "../components/HouseholdProfileFields.vue";
import NotificationsCard from "../components/NotificationsCard.vue";
import PairingKeyModal from "../components/PairingKeyModal.vue";
import PrivacyLockCard from "../components/PrivacyLockCard.vue";
import AppButton from "../components/ui/AppButton.vue";
import AppSheet from "../components/ui/AppSheet.vue";

type SettingsSubSheet = "pairing" | "labels" | "notifications" | "privacy";

const props = defineProps<{
  currentSlot: MemberSlot;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  jarSummary?: DecryptedJarSummaryItem | null;
  jars?: readonly DecryptedJarSummaryItem[];
  isAdmin?: boolean;
  activeMembersCount?: number;
  rulesCount?: number;
  readOnly?: boolean;
  theme: ThemePreference;
  activeThemeSelection: ActiveThemeSelection;
  localCustomThemes: readonly SavedCustomTheme[];
  sharedCustomThemes: readonly SavedCustomTheme[];
  privacyLockConfig: PrivacyLockConfig;
  privacyLockBusy: boolean;
  initiallyShowPairing: boolean;
  busy: boolean;
  offline: boolean;
  errorMessage: string | null;
  savedNotice: string | null;
}>();

const emit = defineEmits<{
  back: [];
  openRules: [];
  saveProfile: [profile: HouseholdProfile];
  togglePause: [paused: boolean];
  enterPreview: [];
  openRoleSwap: [];
  openJarMembers: [];
  openAdminMembers: [];
  exportData: [];
  updateTheme: [preference: ThemePreference];
  selectCustomTheme: [payload: { scope: CustomThemeScope; themeId: string }];
  openNewTheme: [];
  openEditTheme: [theme: SavedCustomTheme];
  openRemixTheme: [theme: SavedCustomTheme];
  deleteCustomTheme: [payload: { scope: CustomThemeScope; themeId: string }];
  enablePin: [payload: { pin: string; blurOnBackground: boolean }];
  disablePin: [];
  toggleBlur: [enabled: boolean];
  lockNow: [];
  openDiagnostics: [];
  dismissPairing: [];
}>();

const activeSubSheet = ref<SettingsSubSheet | null>(props.initiallyShowPairing ? "pairing" : null);
const profileDraft = ref<HouseholdProfile>({ ...props.profile });

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
const isJarOwner = computed(() => props.jarSummary?.role === "owner");
const canSwapRoles = computed(
  () =>
    props.jarSummary === undefined ||
    props.jarSummary === null ||
    canSwapJarRoles(props.jarSummary.members),
);
const isPaused = computed(() => props.household.pausedAt !== null);
const networkDisabled = computed(() => props.busy || props.offline);
const editDisabled = computed(() => props.busy || props.offline || props.readOnly);
const currentAssignerName = computed(() =>
  assignerDisplayName(props.profile, props.household.assignerSlot),
);
const currentEarnerName = computed(() =>
  earnerDisplayName(props.profile, props.household.assignerSlot),
);
const activeJarSectionTitle = computed(() => {
  const name = currentEarnerName.value.trim();
  return name.length > 0 ? `${name}'s Jar` : "This Jar";
});
const coOrganizerCount = computed(
  () => (props.jarSummary?.members ?? []).filter((m) => m.role === "organizer").length,
);
const labelsValue = computed(() => `${props.profile.currencyEmoji} ${props.profile.currencyName}`);
const privacyLockValue = computed(() => {
  const { pinEnabled, blurOnBackground } = props.privacyLockConfig;
  if (pinEnabled && blurOnBackground) {
    return "PIN & blur";
  }
  if (pinEnabled) {
    return "PIN";
  }
  if (blurOnBackground) {
    return "Blur";
  }
  return "Off";
});

function openLabelsSheet(): void {
  profileDraft.value = { ...props.profile };
  activeSubSheet.value = "labels";
}

function handleSubSheetOpenChange(sheet: SettingsSubSheet, open: boolean): void {
  if (!open && activeSubSheet.value === sheet) {
    activeSubSheet.value = null;
    if (sheet === "pairing") {
      emit("dismissPairing");
    }
  }
}

function handleLockNow(): void {
  activeSubSheet.value = null;
  emit("lockNow");
}

function submitProfile(): void {
  emit("saveProfile", {
    ...props.profile,
    ...profileDraft.value,
    ...(props.profile.quickNotes !== undefined ? { quickNotes: props.profile.quickNotes } : {}),
  });
  activeSubSheet.value = null;
}
</script>

<template>
  <div class="space-y-6 pb-4">
    <div class="flex items-center justify-between gap-2">
      <h2 class="hidden text-[22px] font-bold tracking-tight text-ink lg:block">Settings</h2>
      <AppButton variant="ghost" size="sm" class="ml-auto lg:ml-0" @click="emit('back')">
        <ArrowLeft class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        Back
      </AppButton>
    </div>

    <div
      v-if="errorMessage !== null"
      role="alert"
      class="rounded-[14px] border border-danger/40 bg-danger-soft px-4 py-3 text-xs font-medium text-danger"
    >
      {{ errorMessage }}
    </div>

    <div
      v-if="savedNotice !== null"
      role="status"
      aria-live="polite"
      class="rounded-[14px] border border-positive/40 bg-positive-soft px-4 py-3 text-xs font-medium text-positive"
    >
      {{ savedNotice }}
    </div>

    <section class="space-y-2">
      <h3 class="px-1 text-xs font-semibold tracking-wide text-ink-subtle uppercase">
        {{ activeJarSectionTitle }}
      </h3>

      <div
        class="divide-y divide-border overflow-hidden rounded-[18px] border border-border bg-surface-card"
      >
        <div class="space-y-3 p-4">
          <div class="flex items-center justify-between gap-3">
            <div class="flex min-w-0 items-center gap-2.5">
              <ArrowLeftRight class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <p class="text-[15px] font-semibold text-ink">Roles</p>
            </div>
            <p class="truncate text-xs text-ink-subtle">
              {{ profile.assignerRoleLabel }}: {{ currentAssignerName }} &middot;
              {{ profile.earnerRoleLabel }}: {{ currentEarnerName }}
            </p>
          </div>

          <div v-if="isAssigner" class="flex flex-wrap items-center gap-2">
            <AppButton
              variant="secondary"
              size="sm"
              data-testid="view-as-earner-button"
              @click="emit('enterPreview')"
            >
              <Eye class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              View as {{ profile.earnerRoleLabel }}
            </AppButton>
            <AppButton
              v-if="canSwapRoles"
              variant="secondary"
              size="sm"
              data-testid="swap-roles-button"
              :disabled="editDisabled"
              @click="emit('openRoleSwap')"
            >
              <ArrowLeftRight class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Swap roles
            </AppButton>
          </div>
        </div>

        <button
          type="button"
          data-testid="open-rules-button"
          class="flex w-full touch-manipulation items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface/70 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset"
          @click="emit('openRules')"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <ScrollText class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <p class="truncate text-[15px] font-semibold text-ink">House rules</p>
          </div>
          <span class="flex shrink-0 items-center gap-1.5 text-xs text-ink-subtle">
            <span v-if="rulesCount !== undefined && rulesCount > 0" class="tabular-nums">
              {{ rulesCount }}
            </span>
            <ChevronRight class="h-4 w-4" aria-hidden="true" />
          </span>
        </button>

        <div
          v-if="isAssigner"
          data-testid="pause-mode-card"
          class="flex items-center justify-between gap-3 p-4"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <Pause class="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <p class="text-[15px] font-semibold text-ink">Pause streaks</p>
          </div>
          <button
            type="button"
            role="switch"
            data-testid="pause-mode-toggle"
            aria-label="Toggle pause mode"
            :aria-checked="isPaused"
            :disabled="editDisabled"
            :class="[
              'relative inline-flex h-7 w-12 shrink-0 touch-manipulation items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50',
              isPaused ? 'bg-accent' : 'bg-border',
            ]"
            @click="emit('togglePause', !isPaused)"
          >
            <span
              :class="[
                'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform',
                isPaused ? 'translate-x-6' : 'translate-x-1',
              ]"
            />
          </button>
        </div>

        <button
          v-if="isAssigner"
          type="button"
          data-testid="open-labels-button"
          class="flex w-full touch-manipulation items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface/70 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset"
          @click="openLabelsSheet"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <SlidersHorizontal class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <p class="truncate text-[15px] font-semibold text-ink">Names, roles, and currency</p>
          </div>
          <span class="flex shrink-0 items-center gap-1.5 text-xs text-ink-subtle">
            <span>{{ labelsValue }}</span>
            <ChevronRight class="h-4 w-4" aria-hidden="true" />
          </span>
        </button>

        <button
          v-if="isJarOwner && jarSummary !== undefined && jarSummary !== null"
          type="button"
          data-testid="manage-jar-button"
          :disabled="networkDisabled"
          class="flex w-full touch-manipulation items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface/70 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset disabled:opacity-50"
          @click="emit('openJarMembers')"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <Users class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <p class="truncate text-[15px] font-semibold text-ink">People in this Jar</p>
          </div>
          <span class="flex shrink-0 items-center gap-1.5 text-xs text-ink-subtle">
            <span
              v-if="jarSummary.jar.status === 'archived'"
              class="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning"
            >
              Archived
            </span>
            <span v-else-if="coOrganizerCount > 0" class="tabular-nums">
              {{ coOrganizerCount }} Co-Organizer{{ coOrganizerCount === 1 ? "" : "s" }}
            </span>
            <ChevronRight class="h-4 w-4" aria-hidden="true" />
          </span>
        </button>

        <button
          type="button"
          data-testid="open-pairing-button"
          class="flex w-full touch-manipulation items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface/70 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset"
          @click="activeSubSheet = 'pairing'"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <KeyRound class="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <p class="truncate text-[15px] font-semibold text-ink">Add another device</p>
          </div>
          <ChevronRight class="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
        </button>
      </div>
    </section>

    <section class="space-y-2">
      <h3 class="px-1 text-xs font-semibold tracking-wide text-ink-subtle uppercase">
        This device
      </h3>

      <div
        class="divide-y divide-border overflow-hidden rounded-[18px] border border-border bg-surface-card"
      >
        <div class="p-4">
          <AppearanceCard
            :theme="theme"
            :active-theme-selection="activeThemeSelection"
            :local-custom-themes="localCustomThemes"
            :shared-custom-themes="sharedCustomThemes"
            :busy="busy"
            :offline="offline || readOnly === true"
            @update-theme="emit('updateTheme', $event)"
            @select-custom-theme="emit('selectCustomTheme', $event)"
            @open-new-theme="emit('openNewTheme')"
            @open-edit-theme="emit('openEditTheme', $event)"
            @open-remix-theme="emit('openRemixTheme', $event)"
            @delete-custom-theme="emit('deleteCustomTheme', $event)"
          />
        </div>

        <button
          type="button"
          data-testid="open-notifications-button"
          class="flex w-full touch-manipulation items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface/70 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset"
          @click="activeSubSheet = 'notifications'"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <Bell class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <p class="truncate text-[15px] font-semibold text-ink">Notifications</p>
          </div>
          <ChevronRight class="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="open-privacy-lock-button"
          class="flex w-full touch-manipulation items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface/70 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset"
          @click="activeSubSheet = 'privacy'"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <Lock class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <p class="truncate text-[15px] font-semibold text-ink">Privacy lock</p>
          </div>
          <span class="flex shrink-0 items-center gap-1.5 text-xs text-ink-subtle">
            <span>{{ privacyLockValue }}</span>
            <ChevronRight class="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      </div>
    </section>

    <section class="space-y-2 pb-2">
      <h3 class="px-1 text-xs font-semibold tracking-wide text-ink-subtle uppercase">
        {{ isAdmin === true ? "Household and data" : "Data" }}
      </h3>

      <div
        class="divide-y divide-border overflow-hidden rounded-[18px] border border-border bg-surface-card"
      >
        <button
          v-if="isAdmin === true"
          type="button"
          data-testid="manage-members-button"
          :disabled="networkDisabled"
          class="flex w-full touch-manipulation items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface/70 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset disabled:opacity-50"
          @click="emit('openAdminMembers')"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <Shield class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <p class="truncate text-[15px] font-semibold text-ink">All household people</p>
          </div>
          <span class="flex shrink-0 items-center gap-1.5 text-xs text-ink-subtle">
            <span
              v-if="activeMembersCount !== undefined && activeMembersCount > 0"
              class="tabular-nums"
            >
              {{ activeMembersCount }}
            </span>
            <ChevronRight class="h-4 w-4" aria-hidden="true" />
          </span>
        </button>

        <button
          type="button"
          data-testid="export-data-button"
          class="flex w-full touch-manipulation items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface/70 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset"
          @click="emit('exportData')"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <Download class="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
            <p class="truncate text-[15px] font-semibold text-ink">Export backup</p>
          </div>
          <ChevronRight class="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="open-diagnostics-button"
          class="flex w-full touch-manipulation items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface/70 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset"
          @click="emit('openDiagnostics')"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <Wrench class="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
            <p class="truncate text-[15px] font-semibold text-ink">Troubleshooting</p>
          </div>
          <ChevronRight class="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
        </button>
      </div>
    </section>

    <AppSheet
      v-if="activeSubSheet === 'pairing'"
      open
      title="Add another device"
      @update:open="handleSubSheetOpenChange('pairing', $event)"
    >
      <PairingKeyModal />
    </AppSheet>

    <AppSheet
      v-if="isAssigner && activeSubSheet === 'labels'"
      open
      title="Names, roles, and currency"
      @update:open="handleSubSheetOpenChange('labels', $event)"
    >
      <form data-testid="household-labels-card" class="space-y-4" @submit.prevent="submitProfile">
        <HouseholdProfileFields
          v-model="profileDraft"
          id-prefix="profile"
          :disabled="editDisabled"
        />

        <AppButton type="submit" block :disabled="editDisabled">
          {{ busy ? "Saving..." : "Save labels" }}
        </AppButton>
      </form>
    </AppSheet>

    <AppSheet
      v-if="activeSubSheet === 'notifications'"
      open
      title="Notifications"
      @update:open="handleSubSheetOpenChange('notifications', $event)"
    >
      <NotificationsCard :profile="profile" :jars="jars ?? []" :offline="offline" />
    </AppSheet>

    <AppSheet
      v-if="activeSubSheet === 'privacy'"
      open
      title="Privacy lock"
      @update:open="handleSubSheetOpenChange('privacy', $event)"
    >
      <PrivacyLockCard
        :config="privacyLockConfig"
        :busy="privacyLockBusy"
        @enable-pin="emit('enablePin', $event)"
        @disable-pin="emit('disablePin')"
        @toggle-blur="emit('toggleBlur', $event)"
        @lock-now="handleLockNow"
      />
    </AppSheet>
  </div>
</template>
