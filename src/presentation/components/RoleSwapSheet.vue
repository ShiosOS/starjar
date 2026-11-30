<script setup lang="ts">
import { ArrowLeftRight, CheckCircle2, RotateCcw } from "@lucide/vue";
import { computed, ref } from "vue";
import type {
  HouseholdProfile,
  HouseholdSnapshot,
  RoleSwapBalanceMode,
} from "../../domain/household/household";
import AppButton from "./ui/AppButton.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  busy: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  confirm: [balanceMode: RoleSwapBalanceMode];
}>();

const balanceMode = ref<RoleSwapBalanceMode>("keep");

const currentAssignerName = computed(() =>
  props.household.assignerSlot === "partner_a"
    ? props.profile.partnerAName
    : props.profile.partnerBName,
);

const nextAssignerName = computed(() =>
  props.household.assignerSlot === "partner_a"
    ? props.profile.partnerBName
    : props.profile.partnerAName,
);

function optionCardClass(mode: RoleSwapBalanceMode): string {
  return balanceMode.value === mode
    ? "border-accent bg-accent-soft text-ink"
    : "border-border bg-surface text-ink-muted";
}

function submitSwap(): void {
  emit("confirm", balanceMode.value);
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="`Hand Off ${profile.assignerRoleLabel} Role`"
    description="Choose whether to carry over the current balance or reset it to 0."
    @update:open="emit('update:open', $event)"
  >
    <form class="space-y-4" @submit.prevent="submitSwap">
      <div class="rounded-2xl border border-border bg-surface p-3.5 text-xs">
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="text-ink-subtle">New {{ profile.assignerRoleLabel }}</p>
            <p class="mt-0.5 text-sm font-semibold text-ink">{{ nextAssignerName }}</p>
          </div>
          <ArrowLeftRight class="h-4 w-4 text-accent" />
          <div class="text-right">
            <p class="text-ink-subtle">New {{ profile.earnerRoleLabel }}</p>
            <p class="mt-0.5 text-sm font-semibold text-ink">{{ currentAssignerName }}</p>
          </div>
        </div>
      </div>

      <div class="space-y-2.5">
        <button
          type="button"
          data-testid="swap-mode-keep"
          :class="[
            'flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition',
            optionCardClass('keep'),
          ]"
          @click="balanceMode = 'keep'"
        >
          <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <div>
            <p class="text-sm font-semibold text-ink">Keep current balance</p>
            <p class="mt-0.5 text-xs text-ink-subtle">
              Carry over {{ household.balance }} {{ profile.currencyEmoji }}
              {{ profile.currencyName }} and log a role swap in Activity.
            </p>
          </div>
        </button>

        <button
          type="button"
          data-testid="swap-mode-reset"
          :class="[
            'flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition',
            optionCardClass('reset'),
          ]"
          @click="balanceMode = 'reset'"
        >
          <RotateCcw class="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div>
            <p class="text-sm font-semibold text-ink">Reset balance to 0</p>
            <p class="mt-0.5 text-xs text-ink-subtle">
              <template v-if="household.balance !== 0">
                Clear {{ household.balance }} {{ profile.currencyEmoji }}
                {{ profile.currencyName }} to 0 and record both a balance reset and role swap.
              </template>
              <template v-else>
                Balance is already 0 {{ profile.currencyEmoji }} {{ profile.currencyName }}.
              </template>
            </p>
          </div>
        </button>
      </div>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton type="submit" variant="primary" block :disabled="busy">
        {{
          busy
            ? "Swapping Roles..."
            : balanceMode === "reset" && household.balance !== 0
              ? "Reset to 0 & Swap Roles"
              : "Confirm Role Swap"
        }}
      </AppButton>
    </form>
  </AppSheet>
</template>
