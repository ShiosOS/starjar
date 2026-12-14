<script setup lang="ts">
import { ChevronRight, Pause, Pin, WifiOff } from "@lucide/vue";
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
import type { JarRole } from "../../../shared/domain/jars/jar";
import type {
  ThemeHeaderEmblem,
  ThemeMode,
} from "../../../shared/domain/device/device-preferences";
import type { BalanceChangeMotion } from "../../application/controller-types";
import type { DecryptedRewardItem } from "../../application/ports";
import StarJarIllustration from "./StarJarIllustration.vue";

const props = withDefaults(
  defineProps<{
    currentSlot: MemberSlot;
    jarRole?: JarRole | undefined;
    currentMemberEmail?: string | undefined;
    household: HouseholdSnapshot;
    profile: HouseholdProfile;
    liveConnected: boolean;
    offline?: boolean;
    readOnly?: boolean;
    pinnedGoal: DecryptedRewardItem | null;
    emblem?: ThemeHeaderEmblem;
    mode?: ThemeMode;
    balanceChange?: BalanceChangeMotion | null;
  }>(),
  {
    jarRole: undefined,
    currentMemberEmail: undefined,
    emblem: "star",
    mode: "dark",
    balanceChange: null,
  },
);

const emit = defineEmits<{
  openAdjust: [kind: PointAdjustmentKind];
  openGoal: [];
}>();

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
const inDebt = computed(() => props.household.balance < 0);
const isPaused = computed(() => props.household.pausedAt !== null);

const activeMemberName = computed(() => {
  if (props.jarRole === "organizer") {
    const emailPrefix = props.currentMemberEmail?.split("@")[0]?.trim();
    return emailPrefix !== undefined && emailPrefix.length > 0 ? emailPrefix : "Co-Organizer";
  }
  return memberDisplayName(props.profile, props.currentSlot);
});
const activeRoleLabel = computed(() => {
  if (props.jarRole === "organizer") {
    return "Co-Organizer";
  }
  return roleLabelForMember(props.profile, props.household.assignerSlot, props.currentSlot);
});
const earnerName = computed(() => earnerDisplayName(props.profile, props.household.assignerSlot));
const balanceCaption = computed(() =>
  isAssigner.value ? `${earnerName.value}'s balance` : "Your balance",
);
const showConnectionPill = computed(() => props.offline || !props.liveConnected);

const balanceAnimKey = computed(() =>
  props.balanceChange !== null ? `bal-${props.balanceChange.nonce}` : "initial",
);
const balanceRollClass = computed(() => {
  if (props.balanceChange === null) {
    return "";
  }
  return props.balanceChange.direction === "up" ? "sj-balance-roll-up" : "sj-balance-roll-down";
});

const goalClampedBalance = computed(() => Math.max(0, props.household.balance));
const goalReady = computed(
  () => props.pinnedGoal !== null && props.household.balance >= props.pinnedGoal.reward.cost,
);
const goalProgressPercent = computed(() => {
  if (props.pinnedGoal === null || props.pinnedGoal.reward.cost <= 0) {
    return 0;
  }
  if (goalReady.value) {
    return 100;
  }
  return Math.min(99, Math.round((goalClampedBalance.value / props.pinnedGoal.reward.cost) * 100));
});
</script>

<template>
  <section data-starjar-hero class="space-y-5 border-b border-border pb-5 lg:border-b-0 lg:pb-0">
    <div class="flex items-center justify-between gap-4">
      <div class="min-w-0 flex-1">
        <p class="truncate text-xs font-medium text-ink-subtle">
          <template v-if="activeMemberName === activeRoleLabel">
            {{ activeMemberName }}
          </template>
          <template v-else>{{ activeMemberName }} &middot; {{ activeRoleLabel }}</template>
        </p>

        <p class="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span class="sj-balance-slot">
            <span
              :key="balanceAnimKey"
              data-testid="balance-value"
              :class="[
                'sj-balance-num text-5xl leading-none font-medium tracking-tight tabular-nums sm:text-[3.25rem]',
                balanceRollClass,
                inDebt ? 'text-danger' : 'text-ink',
              ]"
            >
              {{ household.balance }}
            </span>
          </span>
          <span class="text-sm font-medium text-ink-muted">
            {{ profile.currencyEmoji }} {{ profile.currencyName }}
          </span>
        </p>

        <p class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-subtle">
          <span>{{ balanceCaption }}</span>
          <span v-if="inDebt" class="font-medium text-danger">&middot; In debt</span>
        </p>

        <div v-if="isPaused || showConnectionPill" class="mt-2.5 flex flex-wrap items-center gap-2">
          <span
            v-if="isPaused"
            data-testid="paused-badge"
            class="inline-flex items-center gap-1 rounded border border-warning/40 bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning"
          >
            <Pause class="h-3 w-3" aria-hidden="true" />
            Paused
          </span>
          <span
            v-if="showConnectionPill"
            :class="[
              'inline-flex items-center gap-1 rounded border border-border bg-surface-card px-2 py-0.5 text-[11px] font-medium',
              offline ? 'text-warning' : 'text-ink-subtle',
            ]"
          >
            <WifiOff class="h-3 w-3" aria-hidden="true" />
            {{ offline ? "Offline" : "Reconnecting" }}
          </span>
        </div>
      </div>

      <StarJarIllustration :emblem="emblem" :mode="mode" :balance-change="balanceChange" />
    </div>

    <button
      v-if="pinnedGoal !== null"
      type="button"
      data-testid="pinned-goal-bar"
      :aria-label="
        goalReady
          ? `Open Rewards to redeem ${pinnedGoal.payload.title}`
          : `View goal ${pinnedGoal.payload.title} in Rewards`
      "
      class="group block w-full touch-manipulation space-y-2 text-left transition-colors focus-visible:outline-none"
      @click="emit('openGoal')"
    >
      <div class="flex items-center justify-between gap-3 text-xs">
        <span
          :class="[
            'flex min-w-0 items-center gap-1.5',
            goalReady ? 'font-medium text-positive' : 'font-normal text-ink-muted',
          ]"
        >
          <Pin
            :class="['h-3.5 w-3.5 shrink-0', goalReady ? 'text-positive' : 'text-accent']"
            aria-hidden="true"
          />
          <span class="truncate">
            <template v-if="goalReady">Ready to redeem {{ pinnedGoal.payload.title }}</template>
            <template v-else>
              {{ goalClampedBalance }} / {{ pinnedGoal.reward.cost }}
              {{ profile.currencyEmoji }} toward {{ pinnedGoal.payload.title }}
            </template>
          </span>
        </span>
        <span class="flex shrink-0 items-center gap-1 tabular-nums">
          <span :class="['text-xs font-medium', goalReady ? 'text-positive' : 'text-ink-subtle']">
            {{ goalProgressPercent }}%
          </span>
          <ChevronRight
            :class="[
              'h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5',
              goalReady ? 'text-positive' : 'text-ink-subtle',
            ]"
            aria-hidden="true"
          />
        </span>
      </div>

      <div
        class="h-[2px] w-full overflow-hidden bg-surface-muted"
        role="progressbar"
        :aria-valuenow="goalProgressPercent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="`Goal progress toward ${pinnedGoal.payload.title}`"
      >
        <div
          :class="[
            'h-full transition-[width,background-color] duration-500 ease-out',
            goalReady ? 'sj-goal-ready-sheen bg-positive' : 'bg-accent',
          ]"
          :style="{ width: `${goalProgressPercent}%` }"
        />
      </div>
    </button>

    <div
      v-if="isAssigner"
      class="grid grid-cols-2 divide-x divide-border overflow-hidden rounded-md border border-border bg-surface-card"
    >
      <button
        type="button"
        data-starjar-hero-bonus
        :disabled="readOnly === true"
        class="inline-flex min-h-11 touch-manipulation items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium text-ink transition hover:bg-positive-soft hover:text-positive disabled:opacity-45"
        @click="emit('openAdjust', 'bonus')"
      >
        <span aria-hidden="true" class="font-semibold text-positive">+</span>
        <span>Bonus</span>
      </button>
      <button
        type="button"
        data-starjar-hero-deduct
        :disabled="readOnly === true"
        class="inline-flex min-h-11 touch-manipulation items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium text-ink transition hover:bg-danger-soft hover:text-danger disabled:opacity-45"
        @click="emit('openAdjust', 'deduction')"
      >
        <span aria-hidden="true" class="font-semibold text-danger">-</span>
        <span>Deduct</span>
      </button>
    </div>
  </section>
</template>
