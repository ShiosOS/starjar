<script setup lang="ts">
import { ListChecks, Minus } from "@lucide/vue";
import { computed, ref } from "vue";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import type { DecryptedHouseRuleItem, RuleSlipInput } from "../../application/ports";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  item: DecryptedHouseRuleItem | null;
  profile: HouseholdProfile;
  busy: boolean;
  offline: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [payload: { item: DecryptedHouseRuleItem; input: RuleSlipInput }];
}>();

const amountText = ref(String(props.item?.rule.defaultDeductionPoints ?? 5));
const note = ref("");
const createMakeup = ref(false);
const makeupTitle = ref("");
const makeupDetail = ref("");
const makeupPointsRestoredText = ref("0");

const effectiveCreateMakeup = computed(() => !props.offline && createMakeup.value);

const parsedAmount = computed(() => {
  const num = Number(amountText.value.trim());
  return Number.isInteger(num) && num > 0 ? num : null;
});

const parsedRestored = computed(() => {
  const trimmed = makeupPointsRestoredText.value.trim();
  if (trimmed.length === 0) {
    return 0;
  }
  const num = Number(trimmed);
  return Number.isInteger(num) && num >= 0 ? num : null;
});

const canSubmit = computed(() => {
  if (props.busy || props.item === null || parsedAmount.value === null) {
    return false;
  }
  if (!effectiveCreateMakeup.value) {
    return true;
  }
  return makeupTitle.value.trim().length > 0 && parsedRestored.value !== null;
});

function digitsOnly(event: Event): string | null {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    const digits = target.value.replace(/[^0-9]/g, "");
    target.value = digits;
    return digits;
  }
  return null;
}

function handleAmountInput(event: Event): void {
  const digits = digitsOnly(event);
  if (digits !== null) {
    amountText.value = digits;
  }
}

function handleRestoredInput(event: Event): void {
  const digits = digitsOnly(event);
  if (digits !== null) {
    makeupPointsRestoredText.value = digits;
  }
}

function toggleCreateMakeup(): void {
  if (props.busy || props.offline) {
    return;
  }
  createMakeup.value = !createMakeup.value;
}

function submitForm(): void {
  if (!canSubmit.value || props.item === null || parsedAmount.value === null) {
    return;
  }
  emit("submit", {
    item: props.item,
    input: {
      amount: parsedAmount.value,
      note: note.value,
      createMakeup: effectiveCreateMakeup.value,
      makeupTitle: makeupTitle.value,
      makeupDetail: makeupDetail.value,
      makeupPointsRestored: parsedRestored.value ?? 0,
    },
  });
}
</script>

<template>
  <AppSheet
    :open="open && item !== null"
    title="Record Rule Slip"
    @update:open="emit('update:open', $event)"
  >
    <form v-if="item !== null" class="space-y-4" @submit.prevent="submitForm">
      <div class="rounded-2xl border border-border bg-surface p-3.5">
        <p class="text-sm font-semibold text-ink">{{ item.payload.title }}</p>
        <p v-if="item.payload.detail.length > 0" class="mt-1 text-xs text-ink-muted">
          {{ item.payload.detail }}
        </p>
      </div>

      <label for="rule-slip-amount" class="block space-y-1.5">
        <span class="block text-xs font-medium text-ink-muted">
          Deduct {{ profile.currencyName }}
        </span>
        <input
          id="rule-slip-amount"
          type="text"
          inputmode="numeric"
          :value="amountText"
          :disabled="busy"
          class="w-full rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-center text-lg font-bold text-ink tabular-nums outline-none focus:border-accent"
          @input="handleAmountInput"
        />
      </label>

      <AppInput
        id="rule-slip-note"
        v-model="note"
        label="Note"
        placeholder="What happened?"
        :maxlength="280"
        :disabled="busy"
      />

      <button
        type="button"
        data-testid="toggle-slip-makeup"
        :aria-pressed="effectiveCreateMakeup"
        :disabled="busy || offline"
        :class="[
          'flex w-full items-center justify-between rounded-2xl border px-3.5 py-3 text-left transition disabled:opacity-60',
          effectiveCreateMakeup ? 'border-accent bg-accent-soft' : 'border-border bg-surface',
        ]"
        @click="toggleCreateMakeup"
      >
        <span class="flex items-center gap-2 text-xs font-semibold text-ink">
          <ListChecks class="h-4 w-4 text-accent" />
          Assign a Make-Up task
        </span>
        <span
          :class="[
            'rounded-full px-2 py-0.5 text-xs font-semibold',
            effectiveCreateMakeup ? 'bg-accent text-accent-ink' : 'bg-surface-card text-ink-subtle',
          ]"
        >
          {{ offline ? "Online only" : effectiveCreateMakeup ? "Yes" : "No" }}
        </span>
      </button>

      <div
        v-if="effectiveCreateMakeup"
        class="space-y-3 rounded-2xl border border-border bg-surface p-3.5"
        data-testid="slip-makeup-fields"
      >
        <AppInput
          id="slip-makeup-title"
          v-model="makeupTitle"
          label="Make-Up task"
          placeholder="e.g. Put shoes away neatly"
          :maxlength="80"
          :disabled="busy"
          required
        />

        <AppInput
          id="slip-makeup-detail"
          v-model="makeupDetail"
          label="Details"
          placeholder="Short note"
          :maxlength="280"
          :disabled="busy"
        />

        <label for="slip-makeup-restored" class="block space-y-1">
          <span class="block text-xs font-medium text-ink-muted">
            {{ profile.currencyName }} restored on sign-off
          </span>
          <input
            id="slip-makeup-restored"
            type="text"
            inputmode="numeric"
            :value="makeupPointsRestoredText"
            :disabled="busy"
            class="w-full rounded-2xl border border-border bg-surface-card px-3 py-2 text-center text-base font-bold text-ink tabular-nums outline-none focus:border-accent sm:text-sm"
            @input="handleRestoredInput"
          />
          <span class="block text-xs text-ink-subtle">
            Leave at 0 for a simple follow-up, or restore {{ profile.currencyName.toLowerCase() }}
            when completed.
          </span>
        </label>
      </div>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton type="submit" variant="danger" block :disabled="!canSubmit">
        <Minus class="mr-1.5 h-4 w-4" />
        {{
          busy
            ? "Saving..."
            : effectiveCreateMakeup
              ? `Deduct -${parsedAmount ?? 0} & Assign Make-Up`
              : `Deduct -${parsedAmount ?? 0} ${profile.currencyName}`
        }}
      </AppButton>
    </form>
  </AppSheet>
</template>
