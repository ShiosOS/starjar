<script setup lang="ts">
import { Minus } from "@lucide/vue";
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

const parsedAmount = computed(() => {
  const num = Number(amountText.value.trim());
  return Number.isInteger(num) && num > 0 ? num : null;
});

const canSubmit = computed(() => !props.busy && props.item !== null && parsedAmount.value !== null);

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

function submitForm(): void {
  if (!canSubmit.value || props.item === null || parsedAmount.value === null) {
    return;
  }
  emit("submit", {
    item: props.item,
    input: {
      amount: parsedAmount.value,
      note: note.value,
    },
  });
}
</script>

<template>
  <AppSheet
    :open="open && item !== null"
    title="Record rule slip"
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

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton type="submit" variant="danger" block :disabled="!canSubmit">
        <Minus class="mr-1.5 h-4 w-4" />
        {{ busy ? "Saving..." : `Deduct -${parsedAmount ?? 0} ${profile.currencyName}` }}
      </AppButton>
    </form>
  </AppSheet>
</template>
