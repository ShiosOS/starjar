<script setup lang="ts">
import { Trash2 } from "@lucide/vue";
import { computed, ref } from "vue";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import type { DecryptedHouseRuleItem, HouseRuleDraftInput } from "../../application/ports";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  editingItem: DecryptedHouseRuleItem | null;
  profile: HouseholdProfile;
  busy: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [payload: { ruleId: string | null; draft: HouseRuleDraftInput }];
  delete: [ruleId: string];
}>();

const title = ref(props.editingItem?.payload.title ?? "");
const detail = ref(props.editingItem?.payload.detail ?? "");
const bonusPointsText = ref(
  props.editingItem?.rule.defaultBonusPoints !== null &&
    props.editingItem?.rule.defaultBonusPoints !== undefined
    ? String(props.editingItem.rule.defaultBonusPoints)
    : "",
);
const deductionPointsText = ref(
  props.editingItem?.rule.defaultDeductionPoints !== null &&
    props.editingItem?.rule.defaultDeductionPoints !== undefined
    ? String(props.editingItem.rule.defaultDeductionPoints)
    : "",
);

function parseOptionalPositive(text: string): number | null | "invalid" {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isInteger(num) && num > 0 ? num : "invalid";
}

const parsedBonus = computed(() => parseOptionalPositive(bonusPointsText.value));
const parsedDeduction = computed(() => parseOptionalPositive(deductionPointsText.value));

const canSubmit = computed(
  () =>
    !props.busy &&
    title.value.trim().length > 0 &&
    parsedBonus.value !== "invalid" &&
    parsedDeduction.value !== "invalid",
);

function digitsOnly(event: Event): string | null {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    const digits = target.value.replace(/[^0-9]/g, "");
    target.value = digits;
    return digits;
  }
  return null;
}

function handleBonusInput(event: Event): void {
  const digits = digitsOnly(event);
  if (digits !== null) {
    bonusPointsText.value = digits;
  }
}

function handleDeductionInput(event: Event): void {
  const digits = digitsOnly(event);
  if (digits !== null) {
    deductionPointsText.value = digits;
  }
}

function submitForm(): void {
  if (!canSubmit.value || parsedBonus.value === "invalid" || parsedDeduction.value === "invalid") {
    return;
  }
  emit("submit", {
    ruleId: props.editingItem?.rule.id ?? null,
    draft: {
      title: title.value,
      detail: detail.value,
      defaultBonusPoints: parsedBonus.value,
      defaultDeductionPoints: parsedDeduction.value,
    },
  });
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="editingItem !== null ? 'Edit House Rule' : 'New House Rule'"
    @update:open="emit('update:open', $event)"
  >
    <form class="space-y-4" @submit.prevent="submitForm">
      <AppInput
        id="rule-title"
        v-model="title"
        label="Rule"
        placeholder="e.g. Shoes off at the door"
        :maxlength="80"
        :disabled="busy"
        required
      />

      <label for="rule-detail" class="block space-y-1.5">
        <span class="block text-xs font-medium text-ink-muted">Details</span>
        <textarea
          id="rule-detail"
          v-model="detail"
          rows="2"
          maxlength="280"
          placeholder="Short note about what this looks like"
          :disabled="busy"
          class="w-full rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-base text-ink outline-none placeholder:text-ink-subtle focus:border-accent sm:text-sm"
        />
      </label>

      <div class="grid grid-cols-2 gap-2.5">
        <label for="rule-bonus-points" class="block space-y-1.5">
          <span class="block text-xs font-medium text-ink-muted">
            Bonus {{ profile.currencyEmoji }}
          </span>
          <input
            id="rule-bonus-points"
            type="text"
            inputmode="numeric"
            placeholder="e.g. 5"
            :value="bonusPointsText"
            :disabled="busy"
            class="w-full rounded-2xl border border-border bg-surface px-3 py-2 text-center text-base font-bold text-ink tabular-nums outline-none placeholder:font-normal placeholder:text-ink-subtle focus:border-accent sm:text-sm"
            @input="handleBonusInput"
          />
        </label>

        <label for="rule-deduction-points" class="block space-y-1.5">
          <span class="block text-xs font-medium text-ink-muted">
            Slip {{ profile.currencyEmoji }}
          </span>
          <input
            id="rule-deduction-points"
            type="text"
            inputmode="numeric"
            placeholder="e.g. 5"
            :value="deductionPointsText"
            :disabled="busy"
            class="w-full rounded-2xl border border-border bg-surface px-3 py-2 text-center text-base font-bold text-ink tabular-nums outline-none placeholder:font-normal placeholder:text-ink-subtle focus:border-accent sm:text-sm"
            @input="handleDeductionInput"
          />
        </label>
      </div>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <div class="space-y-2">
        <AppButton type="submit" variant="primary" block :disabled="!canSubmit">
          {{ busy ? "Saving..." : editingItem !== null ? "Save Rule" : "Add Rule" }}
        </AppButton>
        <AppButton
          v-if="editingItem !== null"
          type="button"
          variant="ghost"
          size="sm"
          block
          :disabled="busy"
          @click="emit('delete', editingItem.rule.id)"
        >
          <Trash2 class="mr-1.5 h-3.5 w-3.5 text-danger" />
          <span class="text-danger">Remove Rule</span>
        </AppButton>
      </div>
    </form>
  </AppSheet>
</template>
