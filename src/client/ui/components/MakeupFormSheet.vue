<script setup lang="ts">
import { computed, ref } from "vue";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import type { MakeupDraftInput } from "../../application/ports";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  profile: HouseholdProfile;
  busy: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [draft: MakeupDraftInput];
}>();

const title = ref("");
const detail = ref("");
const pointsRestoredText = ref("0");

const parsedRestored = computed(() => {
  const trimmed = pointsRestoredText.value.trim();
  if (trimmed.length === 0) {
    return 0;
  }
  const num = Number(trimmed);
  return Number.isInteger(num) && num >= 0 ? num : null;
});

const canSubmit = computed(
  () => !props.busy && title.value.trim().length > 0 && parsedRestored.value !== null,
);

function handleNumeric(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    const digits = target.value.replace(/[^0-9]/g, "");
    target.value = digits;
    pointsRestoredText.value = digits;
  }
}

function submitForm(): void {
  if (!canSubmit.value || parsedRestored.value === null) {
    return;
  }
  emit("submit", {
    title: title.value,
    detail: detail.value,
    pointsRestored: parsedRestored.value,
  });
}
</script>

<template>
  <AppSheet :open="open" title="New Make-Up Task" @update:open="emit('update:open', $event)">
    <form class="space-y-4" @submit.prevent="submitForm">
      <AppInput
        id="makeup-title"
        v-model="title"
        label="Make-Up task"
        placeholder="e.g. Wipe down the dining table"
        :maxlength="80"
        :disabled="busy"
        required
      />

      <AppInput
        id="makeup-detail"
        v-model="detail"
        label="Details"
        placeholder="Short instructions"
        :maxlength="280"
        :disabled="busy"
      />

      <label for="makeup-points-restored" class="block space-y-1.5">
        <span class="block text-xs font-medium text-ink-muted">
          {{ profile.currencyName }} restored on sign-off
        </span>
        <input
          id="makeup-points-restored"
          type="text"
          inputmode="numeric"
          :value="pointsRestoredText"
          :disabled="busy"
          class="w-full rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-center text-base font-bold text-ink tabular-nums outline-none focus:border-accent"
          @input="handleNumeric"
        />
        <span class="block text-xs text-ink-subtle">
          Defaults to 0. Set a number to work off negative balance once signed off.
        </span>
      </label>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton type="submit" variant="primary" block :disabled="!canSubmit">
        {{ busy ? "Saving..." : "Assign Make-Up" }}
      </AppButton>
    </form>
  </AppSheet>
</template>
