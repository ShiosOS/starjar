<script setup lang="ts">
import { Check, Clock, Package, Pencil, Pin, Plus, RotateCcw } from "@lucide/vue";
import { computed } from "vue";
import {
  earnerDisplayName,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import { cooldownRemainingMs } from "../../../shared/domain/rewards/reward";
import type { DecryptedRedemptionItem, DecryptedRewardItem } from "../../application/ports";
import AppButton from "../components/ui/AppButton.vue";

const props = defineProps<{
  currentSlot: MemberSlot;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  rewards: readonly DecryptedRewardItem[];
  redemptions: readonly DecryptedRedemptionItem[];
  loading: boolean;
  busy: boolean;
  offline: boolean;
}>();

const emit = defineEmits<{
  openCreateReward: [];
  openEditReward: [item: DecryptedRewardItem];
  redeemReward: [item: DecryptedRewardItem];
  pinGoal: [rewardId: string | null];
  openResolveRedemption: [payload: { mode: "fulfill" | "refund"; item: DecryptedRedemptionItem }];
}>();

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
const earnerName = computed(() => earnerDisplayName(props.profile, props.household.assignerSlot));
const currencyLower = computed(() => props.profile.currencyName.toLowerCase());

const pendingRedemptions = computed(() =>
  props.redemptions.filter((item) => item.redemption.status === "pending"),
);
const resolvedRedemptions = computed(() =>
  props.redemptions.filter((item) => item.redemption.status !== "pending").slice(0, 6),
);

const pinnedGoal = computed<DecryptedRewardItem | null>(() => {
  const pinnedId = props.household.pinnedRewardId;
  if (pinnedId === null) {
    return null;
  }
  return props.rewards.find((item) => item.reward.id === pinnedId && item.reward.active) ?? null;
});

const pinnedGoalProgress = computed(() => {
  const goal = pinnedGoal.value;
  if (goal === null || goal.reward.cost <= 0) {
    return 0;
  }
  if (props.household.balance >= goal.reward.cost) {
    return 100;
  }
  return Math.min(99, Math.round((Math.max(0, props.household.balance) / goal.reward.cost) * 100));
});

const pinnedGoalRemaining = computed(() =>
  pinnedGoal.value === null
    ? 0
    : Math.max(0, pinnedGoal.value.reward.cost - props.household.balance),
);

function isPinnedGoal(rewardId: string): boolean {
  return props.household.pinnedRewardId === rewardId;
}

function redeemBlockReason(item: DecryptedRewardItem): string | null {
  if (!item.reward.active) {
    return "Paused";
  }
  if (item.reward.stockRemaining !== null && item.reward.stockRemaining <= 0) {
    return "Out of stock";
  }
  const cooldownMs = cooldownRemainingMs(item.reward, Date.now());
  if (cooldownMs > 0) {
    const hours = Math.ceil(cooldownMs / 3_600_000);
    return `Wait ${hours}h`;
  }
  if (props.household.balance < item.reward.cost) {
    return `${item.reward.cost - props.household.balance} to go`;
  }
  return null;
}

const readyNowRewards = computed(() =>
  props.rewards.filter((item) => redeemBlockReason(item) === null),
);
const laterRewards = computed(() =>
  props.rewards.filter((item) => redeemBlockReason(item) !== null),
);
</script>

<template>
  <div class="space-y-6">
    <!-- Saving for pinned goal card -->
    <section
      v-if="pinnedGoal !== null"
      data-testid="saving-goal-card"
      class="rounded-[20px] bg-accent-soft p-4"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold text-accent">Saving for</p>
          <h2 class="mt-0.5 text-xl font-bold tracking-tight text-ink">
            {{ pinnedGoal.payload.title }}
          </h2>
        </div>
        <button
          v-if="!isAssigner && redeemBlockReason(pinnedGoal) === null"
          type="button"
          :disabled="busy"
          class="shrink-0 rounded-2xl bg-accent px-4 py-1.5 text-sm font-semibold text-accent-ink transition hover:opacity-90 disabled:opacity-50"
          @click="emit('redeemReward', pinnedGoal)"
        >
          Get
        </button>
      </div>
      <div class="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-black/10">
        <div
          class="h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
          :style="{ width: `${pinnedGoalProgress}%` }"
        />
      </div>
      <div
        class="mt-2 flex items-center justify-between text-xs font-medium text-ink-muted tabular-nums"
      >
        <span>
          {{ Math.max(0, household.balance) }} of {{ pinnedGoal.reward.cost }} {{ currencyLower }}
        </span>
        <span>
          <template v-if="pinnedGoalRemaining === 0">Ready now</template>
          <template v-else>{{ pinnedGoalRemaining }} to go</template>
        </span>
      </div>
    </section>

    <!-- To hand over / Waiting redemptions -->
    <section v-if="pendingRedemptions.length > 0" class="space-y-3">
      <div class="flex items-baseline justify-between gap-2">
        <h2 class="text-[22px] font-bold tracking-tight text-ink">
          {{ isAssigner ? "To hand over" : "Waiting" }}
        </h2>
        <span class="text-xs font-semibold text-ink-subtle tabular-nums">
          {{ pendingRedemptions.length }}
        </span>
      </div>

      <TransitionGroup tag="ul" name="sj-ledger" class="space-y-3">
        <li
          v-for="item in pendingRedemptions"
          :key="item.redemption.id"
          data-testid="redemption-pending-item"
          class="space-y-3 rounded-[20px] bg-accent-soft p-4"
        >
          <div>
            <p class="text-xs font-semibold text-accent">
              <template v-if="isAssigner">
                {{ earnerName }} spent {{ item.redemption.cost }} {{ currencyLower }}
              </template>
              <template v-else> Waiting for {{ profile.assignerRoleLabel }} </template>
            </p>
            <div class="mt-1 flex items-baseline justify-between gap-3">
              <p class="text-lg font-bold tracking-tight text-ink">{{ item.snapshot.title }}</p>
              <span class="shrink-0 text-sm font-bold text-accent tabular-nums">
                {{ item.redemption.cost }} {{ profile.currencyEmoji }}
              </span>
            </div>
            <p v-if="item.snapshot.description.length > 0" class="mt-1 text-sm text-ink-muted">
              {{ item.snapshot.description }}
            </p>
          </div>

          <div v-if="isAssigner" class="flex items-center gap-2.5">
            <AppButton
              variant="primary"
              size="sm"
              class="min-h-10 flex-1"
              :disabled="busy || offline"
              @click="emit('openResolveRedemption', { mode: 'fulfill', item })"
            >
              <Check class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Deliver
            </AppButton>
            <AppButton
              variant="secondary"
              size="sm"
              class="min-h-10 border-transparent bg-surface"
              :disabled="busy || offline"
              @click="emit('openResolveRedemption', { mode: 'refund', item })"
            >
              <RotateCcw class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Refund
            </AppButton>
          </div>
        </li>
      </TransitionGroup>
    </section>

    <!-- Organizer Reward Management View -->
    <section v-if="isAssigner" class="space-y-3">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <div class="flex items-baseline gap-2.5">
          <h2 class="text-[22px] font-bold tracking-tight text-ink">All rewards</h2>
          <span class="text-xs font-medium text-ink-subtle tabular-nums">
            {{ rewards.length }}
          </span>
        </div>
        <AppButton
          variant="primary"
          size="sm"
          :disabled="busy || offline"
          @click="emit('openCreateReward')"
        >
          <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          New reward
        </AppButton>
      </div>

      <div v-if="loading && rewards.length === 0" class="space-y-3 py-2" aria-busy="true">
        <div v-for="n in 4" :key="n" class="h-16 animate-pulse rounded-2xl bg-surface-muted" />
      </div>

      <div
        v-else-if="rewards.length === 0"
        class="rounded-[20px] border border-border bg-surface-card px-5 py-8 text-center"
      >
        <p class="text-base font-bold text-ink">No rewards yet</p>
        <p class="mt-1 text-xs text-ink-muted">
          Select <strong>New reward</strong> to give {{ earnerName }} something to save toward.
        </p>
      </div>

      <TransitionGroup v-else tag="ul" name="sj-ledger" class="divide-y divide-border">
        <li
          v-for="item in rewards"
          :key="item.reward.id"
          data-testid="reward-item"
          :data-pinned="isPinnedGoal(item.reward.id)"
          :class="[
            'flex items-center justify-between gap-3 py-3.5',
            !item.reward.active ? 'opacity-65' : '',
          ]"
        >
          <div class="min-w-0 flex-1">
            <p class="text-[16px] font-medium break-words text-ink">
              {{ item.payload.title }}
              <span v-if="!item.reward.active" class="ml-1 text-xs font-normal text-ink-subtle">
                &middot; Paused
              </span>
            </p>
            <div
              class="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-subtle tabular-nums"
            >
              <span>{{ item.reward.cost }} {{ currencyLower }}</span>
              <span
                v-if="item.reward.stockRemaining !== null"
                class="inline-flex items-center gap-1"
              >
                <Package class="h-3 w-3 text-warning" aria-hidden="true" />
                {{ item.reward.stockRemaining }} left
              </span>
              <span
                v-if="item.reward.cooldownHours !== null"
                class="inline-flex items-center gap-1"
              >
                <Clock class="h-3 w-3 text-accent" aria-hidden="true" />
                {{ item.reward.cooldownHours }}h cooldown
              </span>
            </div>
            <p v-if="item.payload.description.length > 0" class="mt-0.5 text-xs text-ink-muted">
              {{ item.payload.description }}
            </p>
          </div>

          <div class="flex shrink-0 items-center gap-1">
            <AppButton
              v-if="item.reward.active"
              :variant="isPinnedGoal(item.reward.id) ? 'secondary' : 'ghost'"
              size="sm"
              data-testid="pin-goal-button"
              :aria-pressed="isPinnedGoal(item.reward.id)"
              :aria-label="
                isPinnedGoal(item.reward.id)
                  ? `Unpin ${item.payload.title} goal`
                  : `Pin ${item.payload.title} as goal`
              "
              :disabled="busy || offline"
              @click="emit('pinGoal', isPinnedGoal(item.reward.id) ? null : item.reward.id)"
            >
              <Pin
                :class="[
                  'mr-1 h-3.5 w-3.5',
                  isPinnedGoal(item.reward.id) ? 'text-accent' : 'text-ink-subtle',
                ]"
                aria-hidden="true"
              />
              {{ isPinnedGoal(item.reward.id) ? "Pinned" : "Pin" }}
            </AppButton>

            <AppButton
              variant="ghost"
              size="sm"
              :aria-label="`Edit ${item.payload.title}`"
              :disabled="busy || offline"
              @click="emit('openEditReward', item)"
            >
              <Pencil class="h-3.5 w-3.5" aria-hidden="true" />
            </AppButton>
          </div>
        </li>
      </TransitionGroup>
    </section>

    <!-- Earner Split View: Ready now & Later -->
    <template v-else>
      <div v-if="loading && rewards.length === 0" class="space-y-3 py-2" aria-busy="true">
        <div v-for="n in 4" :key="n" class="h-16 animate-pulse rounded-2xl bg-surface-muted" />
      </div>

      <div
        v-else-if="rewards.length === 0"
        class="rounded-[20px] border border-border bg-surface-card px-5 py-8 text-center"
      >
        <p class="text-base font-bold text-ink">No rewards yet</p>
        <p class="mt-1 text-xs text-ink-muted">
          Rewards added by {{ profile.assignerRoleLabel }} appear here.
        </p>
      </div>

      <template v-else>
        <section v-if="readyNowRewards.length > 0" class="space-y-2">
          <div class="flex items-baseline justify-between gap-2">
            <h2 class="text-[22px] font-bold tracking-tight text-ink">Ready now</h2>
            <span class="text-xs font-medium text-ink-subtle tabular-nums">
              {{ household.balance }} to spend
            </span>
          </div>

          <TransitionGroup tag="ul" name="sj-ledger" class="divide-y divide-border">
            <li
              v-for="item in readyNowRewards"
              :key="item.reward.id"
              data-testid="reward-item"
              :data-pinned="isPinnedGoal(item.reward.id)"
              class="flex items-center justify-between gap-3 py-3.5"
            >
              <div class="min-w-0 flex-1">
                <p class="text-[16px] font-medium break-words text-ink">
                  {{ item.payload.title }}
                </p>
                <p class="mt-0.5 text-xs text-ink-subtle tabular-nums">
                  {{ item.reward.cost }} {{ currencyLower }}
                  <span v-if="item.reward.stockRemaining !== null">
                    &middot; {{ item.reward.stockRemaining }} left
                  </span>
                </p>
                <p v-if="item.payload.description.length > 0" class="mt-0.5 text-xs text-ink-muted">
                  {{ item.payload.description }}
                </p>
              </div>

              <div class="flex shrink-0 items-center gap-1.5">
                <AppButton
                  variant="ghost"
                  size="sm"
                  data-testid="pin-goal-button"
                  :aria-pressed="isPinnedGoal(item.reward.id)"
                  :aria-label="
                    isPinnedGoal(item.reward.id)
                      ? `Unpin ${item.payload.title} goal`
                      : `Pin ${item.payload.title} as goal`
                  "
                  :disabled="busy || offline"
                  @click="emit('pinGoal', isPinnedGoal(item.reward.id) ? null : item.reward.id)"
                >
                  <Pin
                    :class="[
                      'h-3.5 w-3.5',
                      isPinnedGoal(item.reward.id) ? 'text-accent' : 'text-ink-subtle',
                    ]"
                    aria-hidden="true"
                  />
                </AppButton>

                <button
                  type="button"
                  :aria-label="`Redeem ${item.payload.title}`"
                  :disabled="busy"
                  class="rounded-2xl bg-accent px-4 py-1.5 text-sm font-semibold text-accent-ink transition hover:opacity-90 disabled:opacity-50"
                  @click="emit('redeemReward', item)"
                >
                  Get
                </button>
              </div>
            </li>
          </TransitionGroup>
        </section>

        <section v-if="laterRewards.length > 0" class="space-y-2">
          <h2 class="text-[22px] font-bold tracking-tight text-ink">
            {{ readyNowRewards.length > 0 ? "Later" : "Rewards" }}
          </h2>

          <TransitionGroup tag="ul" name="sj-ledger" class="divide-y divide-border">
            <li
              v-for="item in laterRewards"
              :key="item.reward.id"
              data-testid="reward-item"
              :data-pinned="isPinnedGoal(item.reward.id)"
              class="flex items-center justify-between gap-3 py-3.5"
            >
              <div class="min-w-0 flex-1">
                <p class="text-[16px] font-medium break-words text-ink">
                  {{ item.payload.title }}
                </p>
                <p class="mt-0.5 text-xs text-ink-subtle tabular-nums">
                  {{ item.reward.cost }} {{ currencyLower }}
                  <span v-if="item.reward.stockRemaining !== null">
                    &middot; {{ item.reward.stockRemaining }} left
                  </span>
                </p>
              </div>

              <div class="flex shrink-0 items-center gap-2">
                <AppButton
                  v-if="item.reward.active"
                  :variant="isPinnedGoal(item.reward.id) ? 'secondary' : 'ghost'"
                  size="sm"
                  data-testid="pin-goal-button"
                  :aria-pressed="isPinnedGoal(item.reward.id)"
                  :aria-label="
                    isPinnedGoal(item.reward.id)
                      ? `Unpin ${item.payload.title} goal`
                      : `Pin ${item.payload.title} as goal`
                  "
                  :disabled="busy || offline"
                  @click="emit('pinGoal', isPinnedGoal(item.reward.id) ? null : item.reward.id)"
                >
                  <Pin
                    :class="[
                      'mr-1 h-3.5 w-3.5',
                      isPinnedGoal(item.reward.id) ? 'text-accent' : 'text-ink-subtle',
                    ]"
                    aria-hidden="true"
                  />
                  {{ isPinnedGoal(item.reward.id) ? "Pinned" : "Pin" }}
                </AppButton>

                <span class="text-xs font-medium text-ink-subtle tabular-nums">
                  {{ redeemBlockReason(item) }}
                </span>
              </div>
            </li>
          </TransitionGroup>
        </section>
      </template>
    </template>

    <!-- Recent redemptions -->
    <section v-if="resolvedRedemptions.length > 0" class="space-y-2">
      <h2 class="text-sm font-semibold text-ink-muted">Recent redemptions</h2>
      <ul class="divide-y divide-border border-t border-border">
        <li
          v-for="item in resolvedRedemptions"
          :key="item.redemption.id"
          data-testid="redemption-resolved-item"
          class="flex items-start justify-between gap-3 py-3"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium text-ink">{{ item.snapshot.title }}</p>
            <p v-if="item.resolvedNote !== null" class="mt-0.5 text-xs break-words text-ink-muted">
              {{ item.resolvedNote }}
            </p>
          </div>
          <span
            :class="[
              'shrink-0 text-xs font-semibold',
              item.redemption.status === 'fulfilled' ? 'text-positive' : 'text-warning',
            ]"
          >
            {{ item.redemption.status === "fulfilled" ? "Delivered" : "Refunded" }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
