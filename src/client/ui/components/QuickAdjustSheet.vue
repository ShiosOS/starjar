<script setup lang="ts">
import { Minus, Plus } from "@lucide/vue";
import { computed, ref } from "vue";
import type { PointAdjustmentKind } from "../../../shared/domain/activity/activity-entry";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const PRESET_AMOUNTS = [5, 10, 25, 50] as const;

const props = defineProps<{
  open: boolean;
  initialKind: PointAdjustmentKind;
  currentBalance: number;
  profile: HouseholdProfile;
  busy: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [payload: { kind: PointAdjustmentKind; amount: number; note: string }];
}>();

const kind = ref<PointAdjustmentKind>(props.initialKind);
const amountText = ref("10");
const note = ref("");

const parsedAmount = computed(() => {
  const num = Number(amountText.value.trim());
  return Number.isInteger(num) && num > 0 ? num : null;
});

const projectedBalance = computed(() => {
  if (parsedAmount.value === null) {
    return props.currentBalance;
  }
  return kind.value === "bonus"
    ? props.currentBalance + parsedAmount.value
    : props.currentBalance - parsedAmount.value;
});

function handleAmountInput(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    amountText.value = target.value.replace(/[^0-9]/g, "");
  }
}

function submitForm(): void {
  if (parsedAmount.value === null) {
    return;
  }
  emit("submit", {
    kind: kind.value,
    amount: parsedAmount.value,
    note: note.value,
  });
}

function modeButtonClass(target: PointAdjustmentKind): string {
  if (kind.value !== target) {
    return "text-ink-muted";
  }
  return target === "bonus" ? "bg-accent text-accent-ink" : "bg-danger text-accent-ink";
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="kind === 'bonus' ? `Award ${profile.currencyName}` : `Deduct ${profile.currencyName}`"
    description="Encrypted note is stored as ciphertext and synced live."
    @update:open="emit('update:open', $event)"
  >
    <form class="space-y-4" @submit.prevent="submitForm">
      <div class="grid grid-cols-2 rounded-2xl bg-surface p-1">
        <button
          type="button"
          :class="[
            'inline-flex items-center justify-center rounded-xl py-2 text-xs font-semibold transition',
            modeButtonClass('bonus'),
          ]"
          @click="kind = 'bonus'"
        >
          <Plus class="mr-1 h-3.5 w-3.5" />
          Bonus Award
        </button>
        <button
          type="button"
          :class="[
            'inline-flex items-center justify-center rounded-xl py-2 text-xs font-semibold transition',
            modeButtonClass('deduction'),
          ]"
          @click="kind = 'deduction'"
        >
          <Minus class="mr-1 h-3.5 w-3.5" />
          Deduction
        </button>
      </div>

      <div class="grid grid-cols-4 gap-2">
        <button
          v-for="preset in PRESET_AMOUNTS"
          :key="preset"
          type="button"
          :class="[
            'rounded-xl border py-2 text-xs font-semibold transition',
            amountText === String(preset)
              ? 'border-accent bg-accent-soft text-ink'
              : 'border-border bg-surface text-ink-muted',
          ]"
          @click="amountText = String(preset)"
        >
          {{ kind === "bonus" ? "+" : "-" }}{{ preset }}
        </button>
      </div>

      <label for="adjust-amount" class="block space-y-1.5">
        <span class="block text-xs font-medium text-ink-muted">Amount</span>
        <input
          id="adjust-amount"
          type="text"
          inputmode="numeric"
          :value="amountText"
          :disabled="busy"
          class="w-full rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-center text-lg font-bold text-ink tabular-nums outline-none focus:border-accent"
          @input="handleAmountInput"
        />
      </label>

      <AppInput
        id="adjust-note"
        v-model="note"
        label="Private Note (optional, E2EE)"
        :placeholder="kind === 'bonus' ? 'Made dinner without asking!' : 'Skipped bedtime routine'"
        :maxlength="280"
        :disabled="busy"
      />

      <div class="flex items-center justify-between rounded-2xl bg-surface px-3.5 py-2.5 text-xs">
        <span class="text-ink-subtle">New balance</span>
        <span
          :class="['font-semibold tabular-nums', projectedBalance < 0 ? 'text-danger' : 'text-ink']"
        >
          {{ projectedBalance }} {{ profile.currencyEmoji }} {{ profile.currencyName }}
        </span>
      </div>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton
        type="submit"
        :variant="kind === 'bonus' ? 'primary' : 'danger'"
        block
        :disabled="busy || parsedAmount === null"
      >
        {{
          busy
            ? "Saving..."
            : kind === "bonus"
              ? `Award +${parsedAmount ?? 0} ${profile.currencyName}`
              : `Deduct -${parsedAmount ?? 0} ${profile.currencyName}`
        }}
      </AppButton>
    </form>
  </AppSheet>
</template>
