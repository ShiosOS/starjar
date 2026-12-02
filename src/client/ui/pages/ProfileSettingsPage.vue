<script setup lang="ts">
import {
  ArrowLeft,
  ArrowLeftRight,
  Download,
  Eye,
  KeyRound,
  Pause,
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
import AppCard from "../components/ui/AppCard.vue";

const props = defineProps<{
  currentSlot: MemberSlot;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  jarSummary?: DecryptedJarSummaryItem | null;
  jars?: readonly DecryptedJarSummaryItem[];
  isAdmin?: boolean;
  activeMembersCount?: number;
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
}>();

const showPairing = ref(props.initiallyShowPairing);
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
const coOrganizerCount = computed(
  () => (props.jarSummary?.members ?? []).filter((m) => m.role === "organizer").length,
);

function submitProfile(): void {
  emit("saveProfile", {
    ...props.profile,
    ...profileDraft.value,
    ...(props.profile.quickNotes !== undefined ? { quickNotes: props.profile.quickNotes } : {}),
  });
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-base font-bold tracking-tight text-ink">Settings</h2>
      <AppButton variant="ghost" size="sm" @click="emit('back')">
        <ArrowLeft class="mr-1.5 h-3.5 w-3.5" />
        Back
      </AppButton>
    </div>

    <div
      v-if="errorMessage !== null"
      role="alert"
      class="rounded-2xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
    >
      {{ errorMessage }}
    </div>

    <div
      v-if="savedNotice !== null"
      role="status"
      class="rounded-2xl border border-positive/40 bg-positive-soft px-3.5 py-2.5 text-xs font-medium text-positive"
    >
      {{ savedNotice }}
    </div>

    <div class="space-y-4 md:grid md:grid-cols-2 md:items-stretch md:gap-4 md:space-y-0">
      <AppCard class="space-y-3">
        <div class="flex items-center gap-2">
          <ArrowLeftRight class="h-4 w-4 text-accent" />
          <h3 class="text-sm font-semibold text-ink">Roles</h3>
        </div>
        <div class="grid grid-cols-2 gap-2.5 text-xs">
          <div class="rounded-2xl border border-border bg-surface p-3">
            <p class="text-ink-subtle">{{ profile.assignerRoleLabel }}</p>
            <p class="mt-0.5 truncate text-sm font-semibold text-ink">{{ currentAssignerName }}</p>
          </div>
          <div class="rounded-2xl border border-border bg-surface p-3">
            <p class="text-ink-subtle">{{ profile.earnerRoleLabel }}</p>
            <p class="mt-0.5 truncate text-sm font-semibold text-ink">{{ currentEarnerName }}</p>
          </div>
        </div>
        <div v-if="isAssigner" class="flex flex-wrap items-center gap-2">
          <AppButton
            variant="secondary"
            size="sm"
            data-testid="view-as-earner-button"
            @click="emit('enterPreview')"
          >
            <Eye class="mr-1.5 h-3.5 w-3.5" />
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
            <ArrowLeftRight class="mr-1.5 h-3.5 w-3.5" />
            Swap Roles
          </AppButton>
        </div>
      </AppCard>

      <AppCard
        v-if="isJarOwner && jarSummary !== undefined && jarSummary !== null"
        data-testid="jar-members-card"
        class="space-y-3"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <Users class="h-4 w-4 text-accent" />
            <h3 class="text-sm font-semibold text-ink">Jar Members &amp; Lifecycle</h3>
          </div>
          <span
            v-if="jarSummary.jar.status === 'archived'"
            class="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning"
          >
            Archived
          </span>
        </div>
        <p class="text-xs leading-relaxed text-ink-subtle">
          <template v-if="coOrganizerCount > 0">
            {{ coOrganizerCount }} Co-Organizer{{ coOrganizerCount === 1 ? "" : "s" }} helping run
            this Jar. Manage members, archive, or delete this Jar.
          </template>
          <template v-else>
            Add Co-Organizers to help approve tasks, archive this Jar as read-only, or delete it.
          </template>
        </p>
        <AppButton
          variant="secondary"
          size="sm"
          data-testid="manage-jar-button"
          :disabled="networkDisabled"
          @click="emit('openJarMembers')"
        >
          <Users class="mr-1.5 h-3.5 w-3.5" />
          Manage Jar
        </AppButton>
      </AppCard>

      <AppCard v-if="isAdmin === true" data-testid="admin-members-card" class="space-y-3">
        <div class="flex items-center gap-2">
          <Shield class="h-4 w-4 text-accent" />
          <h3 class="text-sm font-semibold text-ink">Household People</h3>
        </div>
        <p class="text-xs leading-relaxed text-ink-subtle">
          Invite family or household members by email, grant Jar creation access, or revoke access.
          <span v-if="activeMembersCount !== undefined && activeMembersCount > 0">
            ({{ activeMembersCount }} active)
          </span>
        </p>
        <AppButton
          variant="secondary"
          size="sm"
          data-testid="manage-members-button"
          :disabled="networkDisabled"
          @click="emit('openAdminMembers')"
        >
          <Shield class="mr-1.5 h-3.5 w-3.5" />
          Manage People
        </AppButton>
      </AppCard>

      <AppCard v-if="isAssigner" data-testid="pause-mode-card" class="space-y-3">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <Pause class="h-4 w-4 text-warning" />
            <div>
              <h3 class="text-sm font-semibold text-ink">Pause Mode</h3>
              <p class="text-xs text-ink-subtle">
                {{
                  isPaused
                    ? "Streaks are protected while paused"
                    : "Protect streaks on trips or sick days"
                }}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            data-testid="pause-mode-toggle"
            aria-label="Toggle Pause Mode"
            :aria-checked="isPaused"
            :disabled="editDisabled"
            :class="[
              'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
              isPaused ? 'bg-accent' : 'bg-border',
            ]"
            @click="emit('togglePause', !isPaused)"
          >
            <span
              :class="[
                'inline-block h-4 w-4 rounded-full bg-white transition-transform',
                isPaused ? 'translate-x-6' : 'translate-x-1',
              ]"
            />
          </button>
        </div>
        <p class="text-xs leading-relaxed text-ink-subtle">
          Turn Pause Mode on during trips, holidays, or sick days so recurring task streaks stay
          safe until you are back.
        </p>
      </AppCard>

      <AppCard class="space-y-3">
        <div class="flex items-center gap-2">
          <KeyRound class="h-4 w-4 text-warning" />
          <h3 class="text-sm font-semibold text-ink">Add Another Device</h3>
        </div>
        <p class="text-xs leading-relaxed text-ink-subtle">
          Show a QR code to link another phone, save your Backup Code, or download a local copy of
          your household data.
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <AppButton variant="secondary" size="sm" @click="showPairing = !showPairing">
            <KeyRound class="mr-1.5 h-3.5 w-3.5" />
            {{ showPairing ? "Hide Backup Code" : "Show Pairing QR & Backup Code" }}
          </AppButton>
          <AppButton
            variant="secondary"
            size="sm"
            data-testid="export-data-button"
            @click="emit('exportData')"
          >
            <Download class="mr-1.5 h-3.5 w-3.5" />
            Export Data
          </AppButton>
        </div>
      </AppCard>

      <PrivacyLockCard
        :config="privacyLockConfig"
        :busy="privacyLockBusy"
        @enable-pin="emit('enablePin', $event)"
        @disable-pin="emit('disablePin')"
        @toggle-blur="emit('toggleBlur', $event)"
        @lock-now="emit('lockNow')"
      />

      <div v-if="showPairing" class="md:col-span-2">
        <PairingKeyModal @close="showPairing = false" />
      </div>

      <div class="md:col-span-2">
        <NotificationsCard :profile="profile" :jars="jars ?? []" :offline="offline" />
      </div>

      <div class="md:col-span-2">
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

      <AppCard
        v-if="isAssigner"
        data-testid="household-labels-card"
        class="space-y-4 md:col-span-2"
      >
        <div class="flex items-center gap-2">
          <SlidersHorizontal class="h-4 w-4 text-accent" />
          <h3 class="text-sm font-semibold text-ink">Household Labels</h3>
        </div>

        <form class="space-y-3" @submit.prevent="submitProfile">
          <HouseholdProfileFields
            v-model="profileDraft"
            id-prefix="profile"
            :disabled="editDisabled"
          />

          <AppButton type="submit" block :disabled="editDisabled">
            {{ busy ? "Saving..." : "Save Labels" }}
          </AppButton>
        </form>
      </AppCard>
    </div>

    <div class="flex justify-center pt-1 pb-2">
      <AppButton
        variant="ghost"
        size="sm"
        data-testid="open-diagnostics-button"
        @click="emit('openDiagnostics')"
      >
        <Wrench class="mr-1.5 h-3.5 w-3.5" />
        Troubleshooting
      </AppButton>
    </div>
  </div>
</template>
