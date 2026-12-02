<script setup lang="ts">
import {
  Check,
  Clock,
  Gift,
  Package,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  ShoppingBag,
} from "@lucide/vue";
import { computed } from "vue";
import type { DecryptedRedemptionItem, DecryptedRewardItem } from "../../application/ports";
import type {
  HouseholdProfile,
  HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import { cooldownRemainingMs } from "../../../shared/domain/rewards/reward";
import AppButton from "../components/ui/AppButton.vue";
import AppCard from "../components/ui/AppCard.vue";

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
const pendingRedemptions = computed(() =>
  props.redemptions.filter((item) => item.redemption.status === "pending"),
);
const resolvedRedemptions = computed(() =>
  props.redemptions.filter((item) => item.redemption.status !== "pending").slice(0, 6),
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
    return `Cooldown (${hours}h)`;
  }
  if (props.household.balance < item.reward.cost) {
    return `Need ${item.reward.cost - props.household.balance} more`;
  }
  return null;
}
</script>

<template>
  <div class="space-y-4">
    <AppCard v-if="pendingRedemptions.length > 0" class="space-y-3 border-accent/40">
      <div class="flex items-center gap-2">
        <Gift class="h-4 w-4 text-accent" />
        <h2 class="text-sm font-semibold text-ink">Waiting</h2>
        <span
          class="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums"
        >
          {{ pendingRedemptions.length }}
        </span>
      </div>

      <ul class="space-y-3">
        <li
          v-for="item in pendingRedemptions"
          :key="item.redemption.id"
          data-testid="redemption-pending-item"
          class="space-y-3 rounded-2xl border border-accent/30 bg-surface p-3.5"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <p class="text-sm font-semibold break-words text-ink">{{ item.snapshot.title }}</p>
              <p
                v-if="item.snapshot.description.length > 0"
                class="text-xs break-words text-ink-muted"
              >
                {{ item.snapshot.description }}
              </p>
            </div>
            <span
              class="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent tabular-nums"
            >
              {{ item.redemption.cost }} {{ profile.currencyEmoji }}
            </span>
          </div>

          <div v-if="isAssigner" class="grid grid-cols-2 gap-2">
            <AppButton
              variant="primary"
              size="sm"
              :disabled="busy || offline"
              @click="emit('openResolveRedemption', { mode: 'fulfill', item })"
            >
              <Check class="mr-1 h-3.5 w-3.5" />
              Done
            </AppButton>
            <AppButton
              variant="secondary"
              size="sm"
              :disabled="busy || offline"
              @click="emit('openResolveRedemption', { mode: 'refund', item })"
            >
              <RotateCcw class="mr-1 h-3.5 w-3.5" />
              Refund
            </AppButton>
          </div>
          <p v-else class="text-xs text-accent">Waiting for {{ profile.assignerRoleLabel }}</p>
        </li>
      </ul>
    </AppCard>

    <AppCard class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <ShoppingBag class="h-4 w-4 text-accent" />
          <h2 class="text-sm font-semibold text-ink">Rewards Shop</h2>
          <span
            class="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-ink-subtle tabular-nums"
          >
            {{ rewards.length }}
          </span>
        </div>
        <AppButton
          v-if="isAssigner"
          variant="primary"
          size="sm"
          :disabled="busy || offline"
          @click="emit('openCreateReward')"
        >
          <Plus class="mr-1 h-3.5 w-3.5" />
          New Reward
        </AppButton>
      </div>

      <div
        v-if="loading && rewards.length === 0"
        class="grid grid-cols-1 gap-3 md:grid-cols-2"
        aria-busy="true"
      >
        <div v-for="n in 4" :key="n" class="h-28 animate-pulse rounded-2xl bg-surface-muted" />
      </div>

      <p v-else-if="rewards.length === 0" class="py-5 text-center text-xs text-ink-subtle">
        <template v-if="isAssigner">
          No rewards in the shop yet. Tap <strong>New Reward</strong> to add treats and perks.
        </template>
        <template v-else>
          No rewards available yet. Rewards added by {{ profile.assignerRoleLabel }} will sync here
          live.
        </template>
      </p>

      <ul v-else class="grid grid-cols-1 gap-3 md:grid-cols-2">
        <li
          v-for="item in rewards"
          :key="item.reward.id"
          data-testid="reward-item"
          :data-pinned="isPinnedGoal(item.reward.id)"
          :class="[
            'sj-reward-ticket flex flex-col justify-between gap-3 p-3.5',
            !item.reward.active ? 'opacity-75' : '',
          ]"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <p class="text-sm font-semibold break-words text-ink">
                {{ item.payload.title }}
                <span
                  v-if="!item.reward.active"
                  class="ml-1.5 rounded-full bg-surface-card px-2 py-0.5 text-xs font-medium text-ink-subtle"
                >
                  Paused
                </span>
              </p>
              <p
                v-if="item.payload.description.length > 0"
                class="text-xs leading-relaxed break-words text-ink-muted"
              >
                {{ item.payload.description }}
              </p>
            </div>
            <span
              class="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent tabular-nums"
            >
              {{ item.reward.cost }} {{ profile.currencyEmoji }}
            </span>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                v-if="item.reward.stockRemaining !== null"
                class="inline-flex items-center gap-1 rounded-full border border-border bg-surface-card px-2 py-0.5 text-xs text-ink-muted"
              >
                <Package class="h-3 w-3 text-warning" />
                {{ item.reward.stockRemaining }} left
              </span>
              <span
                v-if="item.reward.cooldownHours !== null"
                class="inline-flex items-center gap-1 rounded-full border border-border bg-surface-card px-2 py-0.5 text-xs text-ink-muted"
              >
                <Clock class="h-3 w-3 text-accent" />
                {{ item.reward.cooldownHours }}h cooldown
              </span>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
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
                />
                {{ isPinnedGoal(item.reward.id) ? "Pinned Goal" : "Pin Goal" }}
              </AppButton>

              <AppButton
                v-if="isAssigner"
                variant="ghost"
                size="sm"
                :aria-label="`Edit ${item.payload.title}`"
                :disabled="busy || offline"
                @click="emit('openEditReward', item)"
              >
                <Pencil class="h-3.5 w-3.5" />
              </AppButton>

              <AppButton
                v-else
                variant="primary"
                size="sm"
                :aria-label="`Redeem ${item.payload.title}`"
                :disabled="busy || redeemBlockReason(item) !== null"
                @click="emit('redeemReward', item)"
              >
                {{
                  redeemBlockReason(item) ?? `Redeem (${item.reward.cost} ${profile.currencyEmoji})`
                }}
              </AppButton>
            </div>
          </div>
        </li>
      </ul>
    </AppCard>

    <AppCard v-if="resolvedRedemptions.length > 0" class="space-y-3">
      <h2 class="text-sm font-semibold text-ink">Recent Redemptions</h2>
      <ul class="divide-y divide-border">
        <li
          v-for="item in resolvedRedemptions"
          :key="item.redemption.id"
          data-testid="redemption-resolved-item"
          class="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium text-ink">{{ item.snapshot.title }}</p>
            <p v-if="item.resolvedNote !== null" class="mt-0.5 text-xs break-words text-ink-muted">
              {{ item.resolvedNote }}
            </p>
          </div>
          <span
            :class="[
              'shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold',
              item.redemption.status === 'fulfilled'
                ? 'bg-positive/15 text-positive'
                : 'bg-warning/15 text-warning',
            ]"
          >
            {{ item.redemption.status === "fulfilled" ? "Fulfilled" : "Refunded" }}
          </span>
        </li>
      </ul>
    </AppCard>
  </div>
</template>
