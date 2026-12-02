<script setup lang="ts">
import { Copy, Sparkles, UserPlus } from "@lucide/vue";
import { computed, ref } from "vue";
import {
  DEFAULT_HOUSEHOLD_PROFILE,
  type HouseholdProfile,
} from "../../../shared/domain/household/household";
import { parseMemberEmail, type InstanceMember } from "../../../shared/domain/jars/jar";
import type { CreateNewJarInput, DecryptedJarSummaryItem } from "../../application/ports";
import HouseholdProfileFields from "./HouseholdProfileFields.vue";
import { jarDisplayLabel } from "./jar-display";
import PairingKeyModal from "./PairingKeyModal.vue";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  currentMemberId: string;
  instanceMembers: readonly InstanceMember[];
  copyableJars: readonly DecryptedJarSummaryItem[];
  busy: boolean;
  errorMessage: string | null;
  created: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [input: CreateNewJarInput];
  done: [];
}>();

const eligibleMembers = computed(() =>
  props.instanceMembers.filter(
    (member) => member.revokedAt === null && member.id !== props.currentMemberId,
  ),
);

const earnerMode = ref<"existing" | "email">("existing");
const selectedEarnerId = ref<string>(eligibleMembers.value[0]?.id ?? "");
const earnerEmail = ref("");
const selectedCoOrganizerIds = ref<readonly string[]>([]);
const profileDraft = ref<HouseholdProfile>({ ...DEFAULT_HOUSEHOLD_PROFILE });

const sourceJarId = ref<string>("");
const copyTasks = ref(true);
const copyRules = ref(true);
const copyRewards = ref(true);

const effectiveEarnerMode = computed<"existing" | "email">(() =>
  eligibleMembers.value.length > 0 ? earnerMode.value : "email",
);

const effectiveEarnerId = computed<string>(() => {
  if (
    selectedEarnerId.value.length > 0 &&
    eligibleMembers.value.some((member) => member.id === selectedEarnerId.value)
  ) {
    return selectedEarnerId.value;
  }
  return eligibleMembers.value[0]?.id ?? "";
});

const coOrganizerCandidates = computed(() =>
  eligibleMembers.value.filter(
    (member) => effectiveEarnerMode.value !== "existing" || member.id !== effectiveEarnerId.value,
  ),
);

const canSubmit = computed(() => {
  if (props.busy) {
    return false;
  }
  if (effectiveEarnerMode.value === "existing") {
    return effectiveEarnerId.value.trim().length > 0;
  }
  return parseMemberEmail(earnerEmail.value) !== null;
});

function toggleCoOrganizer(memberId: string): void {
  if (selectedCoOrganizerIds.value.includes(memberId)) {
    selectedCoOrganizerIds.value = selectedCoOrganizerIds.value.filter((id) => id !== memberId);
  } else {
    selectedCoOrganizerIds.value = [...selectedCoOrganizerIds.value, memberId];
  }
}

function handleEarnerSelectionChange(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLSelectElement)) {
    return;
  }
  selectedEarnerId.value = target.value;
  selectedCoOrganizerIds.value = selectedCoOrganizerIds.value.filter((id) => id !== target.value);
}

function handleSubmit(): void {
  if (!canSubmit.value) {
    return;
  }
  const mode = effectiveEarnerMode.value;
  const earnerId = effectiveEarnerId.value;
  const parsedEmail = parseMemberEmail(earnerEmail.value);
  if (mode === "existing" && earnerId.trim().length === 0) {
    return;
  }
  if (mode === "email" && parsedEmail === null) {
    return;
  }
  const coOrganizerIds = selectedCoOrganizerIds.value.filter(
    (id) => mode !== "existing" || id !== earnerId,
  );
  const copyFrom =
    sourceJarId.value.trim().length > 0
      ? {
          sourceJarId: sourceJarId.value,
          copyTasks: copyTasks.value,
          copyRules: copyRules.value,
          copyRewards: copyRewards.value,
        }
      : null;

  emit("submit", {
    ...(mode === "existing"
      ? { earnerMemberId: earnerId }
      : { earnerEmail: parsedEmail ?? earnerEmail.value.trim() }),
    ...(coOrganizerIds.length > 0 ? { coOrganizerIds } : {}),
    profile: { ...profileDraft.value },
    ...(copyFrom !== null ? { copyFrom } : {}),
  });
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="created ? 'Jar Ready to Link' : 'New Jar'"
    :description="
      created
        ? 'Share this QR code or Backup Code with the other device to unlock this Jar.'
        : 'Pick who earns points, customize labels, and start fresh or copy from another Jar.'
    "
    @update:open="emit('update:open', $event)"
  >
    <div v-if="created" class="space-y-4">
      <p
        v-if="errorMessage !== null"
        role="alert"
        class="rounded-2xl border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs text-warning"
      >
        {{ errorMessage }}
      </p>
      <PairingKeyModal @close="emit('done')" />
      <AppButton block data-testid="create-jar-done-button" @click="emit('done')">Done</AppButton>
    </div>

    <form v-else class="space-y-4" @submit.prevent="handleSubmit">
      <div class="space-y-2">
        <span class="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <UserPlus class="h-3.5 w-3.5 text-accent" />
          Who is the Earner?
        </span>

        <div v-if="eligibleMembers.length > 0" class="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            :class="[
              'rounded-xl border px-3 py-2 text-xs font-semibold transition',
              effectiveEarnerMode === 'existing'
                ? 'border-accent bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted',
            ]"
            @click="earnerMode = 'existing'"
          >
            Existing Person
          </button>
          <button
            type="button"
            :class="[
              'rounded-xl border px-3 py-2 text-xs font-semibold transition',
              effectiveEarnerMode === 'email'
                ? 'border-accent bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted',
            ]"
            @click="earnerMode = 'email'"
          >
            Invite by Email
          </button>
        </div>

        <div
          v-if="effectiveEarnerMode === 'existing' && eligibleMembers.length > 0"
          class="space-y-1.5"
        >
          <select
            id="create-jar-earner-select"
            aria-label="Select Earner"
            data-testid="create-jar-earner-select"
            :value="effectiveEarnerId"
            :disabled="busy"
            class="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-base text-ink outline-none focus:border-accent sm:text-sm"
            @change="handleEarnerSelectionChange"
          >
            <option v-for="member in eligibleMembers" :key="member.id" :value="member.id">
              {{ member.email }}
            </option>
          </select>
        </div>

        <AppInput
          v-else
          id="create-jar-earner-email"
          v-model="earnerEmail"
          data-testid="create-jar-earner-email"
          label="Earner Email"
          type="email"
          placeholder="alex@example.com"
          :maxlength="254"
          :disabled="busy"
        />
      </div>

      <div v-if="coOrganizerCandidates.length > 0" class="space-y-2">
        <span class="block text-xs font-semibold text-ink">Add Co-Organizers</span>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="candidate in coOrganizerCandidates"
            :key="candidate.id"
            type="button"
            :disabled="busy"
            :class="[
              'rounded-xl border px-2.5 py-1.5 text-xs font-medium transition',
              selectedCoOrganizerIds.includes(candidate.id)
                ? 'border-accent bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted hover:text-ink',
            ]"
            @click="toggleCoOrganizer(candidate.id)"
          >
            {{ candidate.email }}
          </button>
        </div>
      </div>

      <div class="space-y-2 border-t border-border pt-3">
        <span class="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <Sparkles class="h-3.5 w-3.5 text-warning" />
          Names, Roles &amp; Points
        </span>
        <HouseholdProfileFields v-model="profileDraft" id-prefix="create-jar" :disabled="busy" />
      </div>

      <div
        v-if="copyableJars.length > 0"
        data-testid="copy-from-jar-section"
        class="space-y-2.5 rounded-2xl border border-border bg-surface p-3"
      >
        <div class="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <Copy class="h-3.5 w-3.5 text-accent" />
          <span>Copy from Existing Jar</span>
        </div>
        <select
          id="copy-from-jar-select"
          v-model="sourceJarId"
          aria-label="Copy tasks, rules, or rewards from an existing Jar"
          data-testid="copy-from-jar-select"
          :disabled="busy"
          class="w-full rounded-xl border border-border bg-surface-card px-3 py-2 text-base text-ink outline-none focus:border-accent sm:text-xs"
        >
          <option value="">Start fresh</option>
          <option v-for="jarItem in copyableJars" :key="jarItem.jar.id" :value="jarItem.jar.id">
            {{ jarDisplayLabel(jarItem) }}
          </option>
        </select>

        <div v-if="sourceJarId.length > 0" class="flex flex-wrap gap-3 pt-1 text-xs text-ink">
          <label class="inline-flex items-center gap-1.5">
            <input
              v-model="copyTasks"
              type="checkbox"
              data-testid="copy-tasks-checkbox"
              :disabled="busy"
              class="h-4 w-4 accent-accent"
            />
            <span>Tasks</span>
          </label>
          <label class="inline-flex items-center gap-1.5">
            <input
              v-model="copyRules"
              type="checkbox"
              data-testid="copy-rules-checkbox"
              :disabled="busy"
              class="h-4 w-4 accent-accent"
            />
            <span>House Rules</span>
          </label>
          <label class="inline-flex items-center gap-1.5">
            <input
              v-model="copyRewards"
              type="checkbox"
              data-testid="copy-rewards-checkbox"
              :disabled="busy"
              class="h-4 w-4 accent-accent"
            />
            <span>Rewards</span>
          </label>
        </div>
      </div>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton type="submit" block data-testid="create-jar-submit" :disabled="!canSubmit">
        {{ busy ? "Creating Jar..." : "Create Jar" }}
      </AppButton>
    </form>
  </AppSheet>
</template>
