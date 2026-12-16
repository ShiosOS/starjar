<script setup lang="ts">
import { ChevronRight, Pause, WifiOff } from "@lucide/vue";
import { computed } from "vue";
import type { PointAdjustmentKind } from "../../../shared/domain/activity/activity-entry";
import type {
  ThemeHeaderEmblem,
  ThemeMode,
} from "../../../shared/domain/device/device-preferences";
import {
  earnerDisplayName,
  memberDisplayName,
  roleLabelForMember,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import type { JarRole } from "../../../shared/domain/jars/jar";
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
    rewards?: readonly DecryptedRewardItem[];
    emblem?: ThemeHeaderEmblem;
    mode?: ThemeMode;
    balanceChange?: BalanceChangeMotion | null;
    compactMobile?: boolean;
    compactTitle?: string;
    compactSubtitle?: string;
  }>(),
  {
    jarRole: undefined,
    currentMemberEmail: undefined,
    rewards: () => [],
    emblem: "star",
    mode: "dark",
    balanceChange: null,
    compactMobile: false,
    compactTitle: "",
    compactSubtitle: "",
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
const currencyLower = computed(() => props.profile.currencyName.toLowerCase());

const unitCaption = computed(() =>
  isAssigner.value ? `${earnerName.value}'s ${currencyLower.value}` : currencyLower.value,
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

const deltaBadgeText = computed(() => {
  if (props.balanceChange === null) {
    return "";
  }
  return props.balanceChange.delta > 0
    ? `+${props.balanceChange.delta}`
    : `${props.balanceChange.delta}`;
});

const goalReady = computed(
  () => props.pinnedGoal !== null && props.household.balance >= props.pinnedGoal.reward.cost,
);

const goalRemaining = computed(() => {
  if (props.pinnedGoal === null) {
    return 0;
  }
  return Math.max(0, props.pinnedGoal.reward.cost - props.household.balance);
});
</script>

<template>
  <section
    data-starjar-hero
    class="relative z-10 px-5 pt-2 pb-4 text-on-stage sm:px-6 lg:px-8 lg:pt-4 lg:pb-8"
  >
    <div v-if="compactMobile" class="pb-1 lg:hidden">
      <div class="flex items-baseline justify-between gap-3">
        <h1 class="text-[28px] leading-tight font-bold tracking-[-0.03em] text-on-stage">
          {{ compactTitle }}
        </h1>
        <span
          class="rounded-full bg-stage-pill px-3 py-1 text-xs font-semibold text-on-stage tabular-nums"
        >
          {{ household.balance }} {{ currencyLower }}
        </span>
      </div>
      <p v-if="compactSubtitle.length > 0" class="mt-1 text-sm text-on-stage-muted">
        {{ compactSubtitle }}
      </p>
    </div>

    <div :class="compactMobile ? 'hidden lg:block' : 'block'">
      <div class="relative z-10 max-w-[10.75rem] sm:max-w-[13.5rem] lg:max-w-none">
        <p class="truncate text-xs font-medium text-on-stage-muted">
          <template v-if="activeMemberName === activeRoleLabel">
            {{ activeMemberName }}
          </template>
          <template v-else>{{ activeMemberName }} &middot; {{ activeRoleLabel }}</template>
        </p>

        <div class="mt-1 flex items-start gap-2">
          <span class="sj-balance-slot">
            <span
              :key="balanceAnimKey"
              data-testid="balance-value"
              :class="[
                'text-[4.25rem] leading-[0.9] font-bold tracking-[-0.04em] tabular-nums sm:text-[5rem] lg:text-[6rem]',
                balanceRollClass,
                inDebt ? 'opacity-85' : 'text-on-stage',
              ]"
            >
              {{ household.balance }}
            </span>
          </span>

          <span
            v-if="balanceChange !== null"
            :key="`delta-${balanceChange.nonce}`"
            aria-hidden="true"
            class="sj-delta-rise mt-1 inline-flex shrink-0 items-center rounded-full bg-stage-pill px-2.5 py-0.5 text-sm font-bold text-on-stage tabular-nums"
          >
            {{ deltaBadgeText }}
          </span>
        </div>

        <p class="mt-1.5 text-sm font-medium text-on-stage-muted">
          {{ unitCaption }}
          <span v-if="inDebt" class="font-semibold text-on-stage"> &middot; In debt</span>
        </p>

        <button
          v-if="pinnedGoal !== null"
          type="button"
          data-testid="pinned-goal-bar"
          :aria-label="
            goalReady
              ? `Open Rewards to redeem ${pinnedGoal.payload.title}`
              : `View goal ${pinnedGoal.payload.title} in Rewards`
          "
          class="mt-1 inline-flex max-w-full touch-manipulation items-center gap-1 text-left text-xs font-medium text-on-stage transition hover:opacity-85 sm:text-sm"
          @click="emit('openGoal')"
        >
          <span class="truncate">
            <template v-if="goalReady">Ready for {{ pinnedGoal.payload.title }}</template>
            <template v-else>{{ goalRemaining }} to {{ pinnedGoal.payload.title }}</template>
          </span>
          <ChevronRight class="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
        </button>

        <div v-if="isPaused || showConnectionPill" class="mt-2 flex flex-wrap items-center gap-1.5">
          <span
            v-if="isPaused"
            data-testid="paused-badge"
            class="inline-flex items-center gap-1 rounded-full bg-stage-pill px-2.5 py-0.5 text-[11px] font-semibold text-on-stage"
          >
            <Pause class="h-3 w-3" aria-hidden="true" />
            Paused
          </span>
          <span
            v-if="showConnectionPill"
            class="inline-flex items-center gap-1 rounded-full bg-stage-pill px-2.5 py-0.5 text-[11px] font-semibold text-on-stage"
          >
            <WifiOff class="h-3 w-3" aria-hidden="true" />
            {{ offline ? "Offline" : "Reconnecting" }}
          </span>
        </div>

        <div v-if="isAssigner" class="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-starjar-hero-bonus
            :disabled="readOnly === true"
            class="inline-flex min-h-9 touch-manipulation items-center gap-1 rounded-[12px] bg-stage-pill px-3.5 py-1.5 text-xs font-semibold text-on-stage transition hover:bg-stage-pill-hover active:scale-[0.98] disabled:opacity-45 lg:min-h-10 lg:rounded-[14px] lg:px-4 lg:text-sm"
            @click="emit('openAdjust', 'bonus')"
          >
            <span aria-hidden="true">+</span>
            <span>Bonus</span>
          </button>
          <button
            type="button"
            data-starjar-hero-deduct
            :disabled="readOnly === true"
            class="inline-flex min-h-9 touch-manipulation items-center gap-1 rounded-[12px] bg-stage-pill px-3.5 py-1.5 text-xs font-semibold text-on-stage transition hover:bg-stage-pill-hover active:scale-[0.98] disabled:opacity-45 lg:min-h-10 lg:rounded-[14px] lg:px-4 lg:text-sm"
            @click="emit('openAdjust', 'deduction')"
          >
            <span aria-hidden="true">-</span>
            <span>Deduct</span>
          </button>
        </div>
      </div>

      <div
        :class="[
          'flex justify-end lg:mt-4 lg:pr-2',
          isAssigner ? '-mt-20 sm:-mt-24' : '-mt-28 sm:-mt-32',
        ]"
      >
        <StarJarIllustration
          :emblem="emblem"
          :mode="mode"
          :balance="household.balance"
          :rewards="rewards"
          :pinned-reward-id="pinnedGoal?.reward.id ?? null"
          :balance-change="balanceChange"
          size="hero"
        />
      </div>
    </div>
  </section>
</template>
