<script setup lang="ts">
import { Minus, Pause, Plus, WifiOff } from "@lucide/vue";
import { computed } from "vue";
import type { PointAdjustmentKind } from "../../../shared/domain/activity/activity-entry";
import {
  earnerDisplayName,
  memberDisplayName,
  roleLabelForMember,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  currentSlot: MemberSlot;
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
const isPaused = computed(() => props.household.pausedAt !== null);

const activeMemberName = computed(() => memberDisplayName(props.profile, props.currentSlot));
const activeRoleLabel = computed(() =>
  roleLabelForMember(props.profile, props.household.assignerSlot, props.currentSlot),
);
const earnerName = computed(() => earnerDisplayName(props.profile, props.household.assignerSlot));
const showConnectionPill = computed(() => props.offline || !props.liveConnected);
</script>

<template>
  <AppCard class="space-y-4">
    <div class="flex items-start justify-between gap-3">
      <div>
        <p class="text-xs font-medium text-ink-subtle">
          <template v-if="activeMemberName === activeRoleLabel">
            {{ activeMemberName }}
          </template>
          <template v-else> {{ activeMemberName }} &middot; {{ activeRoleLabel }} </template>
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

      <div
        v-if="isPaused || showConnectionPill"
        class="flex flex-wrap items-center justify-end gap-1.5"
      >
        <span
          v-if="isPaused"
          data-testid="paused-badge"
          class="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning"
        >
          <Pause class="h-3 w-3" />
          Paused
        </span>
        <span
          v-if="showConnectionPill"
          :class="[
            'inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-medium',
            offline ? 'text-warning' : 'text-ink-subtle',
          ]"
        >
          <WifiOff class="h-3 w-3" />
          {{ offline ? "Offline" : "Reconnecting" }}
        </span>
      </div>
    </div>

    <div v-if="isAssigner" class="grid grid-cols-2 gap-2.5">
      <AppButton variant="primary" size="md" @click="emit('openAdjust', 'bonus')">
        <Plus class="mr-1.5 h-4 w-4" />
        Bonus
      </AppButton>
      <AppButton variant="secondary" size="md" @click="emit('openAdjust', 'deduction')">
        <Minus class="mr-1.5 h-4 w-4" />
        Deduct
      </AppButton>
    </div>
  </AppCard>
</template>
