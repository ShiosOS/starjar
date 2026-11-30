<script setup lang="ts">
import { Minus, Plus, ShieldCheck, Wifi, WifiOff } from "@lucide/vue";
import { computed } from "vue";
import type { PointAdjustmentKind } from "../../../shared/domain/activity/activity-entry";
import {
  earnerDisplayName,
  partnerDisplayName,
  roleLabelForPartner,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { PartnerSlot } from "../../../shared/domain/household/partner-slot";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  currentSlot: PartnerSlot;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  liveConnected: boolean;
  offline?: boolean;
}>();

const emit = defineEmits<{
  openAdjust: [kind: PointAdjustmentKind];
}>();

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
const inDebt = computed(() => props.household.balance < 0);

const activePartnerName = computed(() => partnerDisplayName(props.profile, props.currentSlot));
const activeRoleLabel = computed(() =>
  roleLabelForPartner(props.profile, props.household.assignerSlot, props.currentSlot),
);
const earnerName = computed(() => earnerDisplayName(props.profile, props.household.assignerSlot));
</script>

<template>
  <AppCard class="space-y-4">
    <div class="flex items-start justify-between gap-3">
      <div>
        <p class="text-xs font-medium text-ink-subtle">
          {{ activePartnerName }} &middot; {{ activeRoleLabel }}
        </p>
        <p class="mt-1 flex items-baseline gap-2">
          <span
            data-testid="balance-value"
            :class="[
              'text-4xl font-bold tracking-tight tabular-nums',
              inDebt ? 'text-danger' : 'text-ink',
            ]"
          >
            {{ household.balance }}
          </span>
          <span class="text-base font-medium text-ink-muted">
            {{ profile.currencyEmoji }} {{ profile.currencyName }}
          </span>
        </p>
        <p class="mt-1 text-xs text-ink-subtle">
          <span>{{ earnerName }}'s balance</span>
          <span
            v-if="inDebt"
            class="ml-2 inline-block rounded-full bg-danger/15 px-2 py-0.5 font-semibold text-danger"
          >
            In debt
          </span>
        </p>
      </div>

      <div class="flex flex-col items-end gap-1.5">
        <span
          class="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-positive"
        >
          <ShieldCheck class="h-3.5 w-3.5" />
          E2EE
        </span>
        <span
          :class="[
            'inline-flex items-center gap-1 text-xs',
            offline ? 'text-warning' : liveConnected ? 'text-positive' : 'text-ink-subtle',
          ]"
        >
          <Wifi v-if="!offline && liveConnected" class="h-3 w-3" />
          <WifiOff v-else class="h-3 w-3" />
          {{ offline ? "Offline" : liveConnected ? "Live" : "Syncing" }}
        </span>
      </div>
    </div>

    <div v-if="isAssigner" class="grid grid-cols-2 gap-2.5">
      <AppButton
        variant="primary"
        size="md"
        :disabled="offline === true"
        @click="emit('openAdjust', 'bonus')"
      >
        <Plus class="mr-1.5 h-4 w-4" />
        Award Bonus
      </AppButton>
      <AppButton
        variant="secondary"
        size="md"
        :disabled="offline === true"
        @click="emit('openAdjust', 'deduction')"
      >
        <Minus class="mr-1.5 h-4 w-4" />
        Deduct
      </AppButton>
    </div>
  </AppCard>
</template>
