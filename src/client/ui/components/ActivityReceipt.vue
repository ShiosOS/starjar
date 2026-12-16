<script setup lang="ts">
import { computed } from "vue";
import type { ActivityType } from "../../../shared/domain/activity/activity-entry";
import type { WeeklyRecapSummary } from "../../../shared/domain/activity/weekly-recap";
import type {
  HouseholdProfile,
  HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import { assertNever } from "../../../shared/domain/shared/exhaustive";
import type { DecryptedActivityItem } from "../../application/ports";

const props = defineProps<{
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  jarTitle: string;
  items: readonly DecryptedActivityItem[];
  weeklyRecap: WeeklyRecapSummary;
}>();

interface ReceiptLine {
  readonly id: string;
  readonly label: string;
  readonly amountText: string;
  readonly hasHeart: boolean;
}

function shortTypeTitle(type: ActivityType): string {
  switch (type) {
    case "bonus_awarded":
      return "Bonus";
    case "points_deducted":
      return "Adjustment";
    case "quest_completed":
      return "Task done";
    case "quest_approved":
      return "Task approved";
    case "reward_redeemed":
      return "Reward";
    case "reward_refunded":
      return "Refunded";
    case "role_swapped":
      return "Roles swapped";
    case "balance_reset":
      return "Reset";
    default:
      return assertNever(type, "Unhandled activity entry type");
  }
}

function formatSigned(delta: number): string {
  if (delta > 0) {
    return `+${delta}`;
  }
  if (delta < 0) {
    return `${delta}`;
  }
  return "0";
}

const receiptLines = computed<readonly ReceiptLine[]>(() =>
  props.items.slice(0, 6).map((item) => ({
    id: item.entry.id,
    label: shortTypeTitle(item.entry.entryType),
    amountText: item.entry.entryType === "role_swapped" ? "Swap" : formatSigned(item.entry.delta),
    hasHeart: item.entry.reactions.length > 0,
  })),
);

const totalSpent = computed(() => {
  let spent = 0;
  for (const item of props.items) {
    if (item.entry.delta < 0) {
      spent += Math.abs(item.entry.delta);
    }
  }
  return spent;
});
</script>

<template>
  <div class="mx-auto w-full max-w-[350px] px-2 pt-1 pb-4 lg:max-w-[385px] lg:pt-6">
    <div class="sj-receipt rounded-t-[4px] px-6 pt-6 pb-9 text-[13.5px]">
      <div class="text-center">
        <p class="text-[26px] leading-none font-extrabold tracking-[-0.04em]">Starjar</p>
        <p class="sj-receipt-muted mt-1 text-xs font-medium">
          {{ jarTitle }} &middot; {{ profile.currencyName }}
        </p>
      </div>

      <p class="sj-receipt-muted mt-4 text-[11px] font-semibold tracking-wider uppercase">
        Recent activity
      </p>

      <p v-if="receiptLines.length === 0" class="sj-receipt-muted mt-3 text-xs">
        No entries yet. Completed tasks and rewards appear here.
      </p>

      <div v-else class="mt-2 space-y-1.5">
        <div v-for="line in receiptLines" :key="line.id" class="flex items-baseline gap-2">
          <span class="max-w-[66%] truncate font-medium">
            {{ line.label }}
            <span v-if="line.hasHeart" class="text-accent" aria-hidden="true">&#9829;</span>
          </span>
          <span class="sj-receipt-leader" aria-hidden="true" />
          <span class="shrink-0 font-semibold tabular-nums">{{ line.amountText }}</span>
        </div>
      </div>

      <div class="sj-receipt-total mt-4 space-y-1.5 pt-3">
        <div v-if="weeklyRecap.hasActivity" class="flex items-baseline gap-2 text-xs">
          <span class="sj-receipt-muted font-medium">Earned (7d)</span>
          <span class="sj-receipt-leader" aria-hidden="true" />
          <span class="font-semibold tabular-nums">+{{ weeklyRecap.starsEarned }}</span>
        </div>
        <div v-if="totalSpent > 0" class="flex items-baseline gap-2 text-xs">
          <span class="sj-receipt-muted font-medium">Spent</span>
          <span class="sj-receipt-leader" aria-hidden="true" />
          <span class="font-semibold tabular-nums">-{{ totalSpent }}</span>
        </div>
        <div class="flex items-baseline gap-2 text-base font-bold">
          <span>In the jar</span>
          <span class="sj-receipt-leader" aria-hidden="true" />
          <span data-testid="receipt-balance-value" class="tabular-nums">{{
            household.balance
          }}</span>
        </div>
      </div>

      <div class="sj-receipt-barcode" aria-hidden="true" />
    </div>
  </div>
</template>
