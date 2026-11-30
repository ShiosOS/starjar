<script setup lang="ts">
import { Check, RotateCcw } from "@lucide/vue";
import { ref } from "vue";
import type { DecryptedRedemptionItem } from "../../application/rewards/reward-session";
import type { HouseholdProfile } from "../../domain/household/household";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  mode: "fulfill" | "refund";
  item: DecryptedRedemptionItem | null;
  profile: HouseholdProfile;
  busy: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  confirm: [payload: { mode: "fulfill" | "refund"; item: DecryptedRedemptionItem; note: string }];
}>();

const note = ref("");

function submitForm(): void {
  if (props.item === null) {
    return;
  }
  emit("confirm", {
    mode: props.mode,
    item: props.item,
    note: note.value,
  });
}
</script>

<template>
  <AppSheet
    :open="open && item !== null"
    :title="mode === 'fulfill' ? 'Mark Reward Fulfilled' : 'Refund Redemption'"
    :description="
      mode === 'fulfill'
        ? 'Marks this treat as delivered without changing the current balance.'
        : `Credits +${item?.redemption.cost ?? 0} ${profile.currencyEmoji} ${profile.currencyName} back and restores stock if limited.`
    "
    @update:open="emit('update:open', $event)"
  >
    <form v-if="item !== null" class="space-y-4" @submit.prevent="submitForm">
      <div class="rounded-2xl border border-border bg-surface p-3.5">
        <div class="flex items-start justify-between gap-2">
          <p class="text-sm font-semibold text-ink">{{ item.snapshot.title }}</p>
          <span class="shrink-0 text-xs font-bold text-accent tabular-nums">
            {{ item.redemption.cost }} {{ profile.currencyEmoji }}
          </span>
        </div>
      </div>

      <AppInput
        id="redemption-resolve-note"
        v-model="note"
        :label="
          mode === 'fulfill'
            ? 'Fulfillment Note (optional, E2EE)'
            : 'Refund Reason (optional, E2EE)'
        "
        :placeholder="
          mode === 'fulfill' ? 'Booked for Friday night!' : 'Rain check — refunded for next week'
        "
        :maxlength="280"
        :disabled="busy"
      />

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton
        type="submit"
        :variant="mode === 'fulfill' ? 'primary' : 'danger'"
        block
        :disabled="busy"
      >
        <Check v-if="mode === 'fulfill'" class="mr-1.5 h-4 w-4" />
        <RotateCcw v-else class="mr-1.5 h-4 w-4" />
        {{
          busy
            ? "Saving..."
            : mode === "fulfill"
              ? "Confirm Fulfilled"
              : `Refund +${item.redemption.cost} ${profile.currencyName}`
        }}
      </AppButton>
    </form>
  </AppSheet>
</template>
