<script setup lang="ts">
import { ChevronRight, Minus, Pause, Pin, Plus, WifiOff } from "@lucide/vue";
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
import type { DecryptedRewardItem } from "../../application/ports";
import StarJarIllustration from "./StarJarIllustration.vue";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";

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
  }>(),
  {
    jarRole: undefined,
    currentMemberEmail: undefined,
    emblem: "star",
    mode: "dark",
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
  <AppCard data-starjar-hero class="space-y-4">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0 flex-1">
        <p class="truncate text-xs font-medium text-ink-subtle">
          <template v-if="activeMemberName === activeRoleLabel">
            {{ activeMemberName }}
          </template>
          <template v-else> {{ activeMemberName }} &middot; {{ activeRoleLabel }} </template>
        </p>
        <p class="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            :key="household.balance"
            data-testid="balance-value"
            :class="[
              'sj-balance-pop text-4xl font-bold tracking-tight tabular-nums',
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
          <span>{{ balanceCaption }}</span>
          <span
            v-if="inDebt"
            class="ml-2 inline-block rounded-full bg-danger-soft px-2 py-0.5 font-semibold text-danger"
          >
            In debt
          </span>
        </p>

        <div v-if="isPaused || showConnectionPill" class="mt-2 flex flex-wrap items-center gap-1.5">
          <span
            v-if="isPaused"
            data-testid="paused-badge"
            class="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning"
          >
            <Pause class="h-3 w-3" aria-hidden="true" />
            Paused
          </span>
          <span
            v-if="showConnectionPill"
            :class="[
              'inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-medium',
              offline ? 'text-warning' : 'text-ink-subtle',
            ]"
          >
            <WifiOff class="h-3 w-3" aria-hidden="true" />
            {{ offline ? "Offline" : "Reconnecting" }}
          </span>
        </div>
      </div>

      <StarJarIllustration :emblem="emblem" :mode="mode" />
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
      :class="[
        'block w-full touch-manipulation space-y-1.5 rounded-2xl border px-3.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
        goalReady
          ? 'border-positive/40 bg-positive-soft/60 hover:bg-positive-soft'
          : 'border-border bg-surface hover:border-accent/40 hover:bg-surface-muted/60',
      ]"
      @click="emit('openGoal')"
    >
      <div class="flex items-center justify-between gap-2 text-xs">
        <span
          :class="[
            'flex min-w-0 items-center gap-1.5',
            goalReady ? 'font-semibold text-positive' : 'font-medium text-ink-muted',
          ]"
        >
          <Pin
            :class="['h-3.5 w-3.5 shrink-0', goalReady ? 'text-positive' : 'text-accent']"
            aria-hidden="true"
          />
          <span class="truncate">
            <template v-if="goalReady"> Ready to redeem {{ pinnedGoal.payload.title }} </template>
            <template v-else>
              {{ goalClampedBalance }} / {{ pinnedGoal.reward.cost }}
              {{ profile.currencyEmoji }} toward {{ pinnedGoal.payload.title }}
            </template>
          </span>
        </span>
        <span class="flex shrink-0 items-center gap-0.5">
          <span
            :class="[
              'text-xs font-semibold tabular-nums',
              goalReady ? 'text-positive' : 'text-ink-subtle',
            ]"
          >
            {{ goalProgressPercent }}%
          </span>
          <ChevronRight
            :class="['h-3.5 w-3.5', goalReady ? 'text-positive' : 'text-ink-subtle']"
            aria-hidden="true"
          />
        </span>
      </div>

      <div
        class="h-2.5 w-full overflow-hidden rounded-full border border-border/50 bg-surface-muted"
        role="progressbar"
        :aria-valuenow="goalProgressPercent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="`Goal progress toward ${pinnedGoal.payload.title}`"
      >
        <div
          :class="[
            'h-full rounded-full transition-[width,background-color] duration-500 ease-out',
            goalReady ? 'bg-positive' : 'bg-accent',
          ]"
          :style="{ width: `${goalProgressPercent}%` }"
        />
      </div>
    </button>

    <div v-if="isAssigner" class="grid grid-cols-2 gap-2.5">
      <AppButton
        variant="secondary"
        size="md"
        data-starjar-hero-bonus
        class="border-positive/55 bg-positive-soft text-positive"
        :disabled="readOnly === true"
        @click="emit('openAdjust', 'bonus')"
      >
        <Plus class="mr-1.5 h-4 w-4" aria-hidden="true" />
        Bonus
      </AppButton>
      <AppButton
        variant="secondary"
        size="md"
        data-starjar-hero-deduct
        class="border-danger/55 bg-danger-soft text-danger"
        :disabled="readOnly === true"
        @click="emit('openAdjust', 'deduction')"
      >
        <Minus class="mr-1.5 h-4 w-4" aria-hidden="true" />
        Deduct
      </AppButton>
    </div>
  </AppCard>
</template>
