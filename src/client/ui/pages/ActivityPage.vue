<script setup lang="ts">
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  History,
  RefreshCw,
  RotateCcw,
} from "@lucide/vue";
import { computed } from "vue";
import type { DecryptedActivityItem } from "../../application/ports";
import {
  ACTIVITY_REACTIONS,
  type ActivityEntry,
  type ActivityReaction,
  type ActivityType,
} from "../../../shared/domain/activity/activity-entry";
import type { WeeklyRecapSummary } from "../../../shared/domain/activity/weekly-recap";
import {
  memberDisplayName,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import { assertNever } from "../../../shared/domain/shared/exhaustive";
import WeeklyRecapCard from "../components/WeeklyRecapCard.vue";
import AppButton from "../components/ui/AppButton.vue";
import AppCard from "../components/ui/AppCard.vue";

const props = defineProps<{
  currentSlot: MemberSlot;
  household: HouseholdSnapshot;
  items: readonly DecryptedActivityItem[];
  hasMore: boolean;
  loading: boolean;
  busy: boolean;
  offline: boolean;
  profile: HouseholdProfile;
  weeklyRecap: WeeklyRecapSummary;
}>();

const emit = defineEmits<{
  loadMore: [];
  refresh: [];
  reverseAdjustment: [item: DecryptedActivityItem];
  react: [payload: { entryId: string; reaction: ActivityReaction }];
}>();

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);

const reversedTargetIds = computed(() => {
  const ids = new Set<string>();
  for (const item of props.items) {
    if (
      (item.entry.entryType === "bonus_awarded" || item.entry.entryType === "points_deducted") &&
      item.entry.refId !== null
    ) {
      ids.add(item.entry.refId);
    }
  }
  return ids;
});

const latestReversibleEntryId = computed<string | null>(() => {
  if (!isAssigner.value) {
    return null;
  }
  for (const item of props.items) {
    if (item.entry.entryType === "bonus_awarded" || item.entry.entryType === "points_deducted") {
      if (item.entry.refId === null && !reversedTargetIds.value.has(item.entry.id)) {
        return item.entry.id;
      }
      return null;
    }
  }
  return null;
});

function actorName(slot: MemberSlot): string {
  return memberDisplayName(props.profile, slot);
}

function reactorsFor(entry: ActivityEntry, emoji: ActivityReaction): readonly MemberSlot[] {
  return entry.reactions
    .filter((record) => record.reaction === emoji)
    .map((record) => record.memberSlot);
}

function hasMyReaction(entry: ActivityEntry, emoji: ActivityReaction): boolean {
  return entry.reactions.some(
    (record) => record.memberSlot === props.currentSlot && record.reaction === emoji,
  );
}

function reactorSummary(entry: ActivityEntry, emoji: ActivityReaction): string {
  const slots = reactorsFor(entry, emoji);
  if (slots.length === 0) {
    return "";
  }
  if (slots.length === 1 && slots[0] !== undefined) {
    return actorName(slots[0]);
  }
  return String(slots.length);
}

function reactionAriaLabel(entry: ActivityEntry, emoji: ActivityReaction): string {
  const slots = reactorsFor(entry, emoji);
  const active = hasMyReaction(entry, emoji);
  if (slots.length === 0) {
    return `React with ${emoji}`;
  }
  const names = slots.map((slot) => actorName(slot)).join(", ");
  return active
    ? `Remove ${emoji} reaction (${names})`
    : `React with ${emoji} (reacted by ${names})`;
}

function titleForType(type: ActivityType): string {
  switch (type) {
    case "bonus_awarded":
      return "Bonus Awarded";
    case "points_deducted":
      return "Points Deducted";
    case "quest_completed":
      return "Quest Completed";
    case "quest_approved":
      return "Quest Approved";
    case "reward_redeemed":
      return "Reward Redeemed";
    case "reward_refunded":
      return "Reward Refunded";
    case "role_swapped":
      return "Roles Swapped";
    case "balance_reset":
      return "Balance Reset";
    case "makeup_cleared":
      return "Make-Up Cleared";
    default:
      return assertNever(type, "Unhandled activity entry type");
  }
}

function badgeClass(type: ActivityType, delta: number): string {
  if (type === "role_swapped") {
    return "bg-accent-soft text-accent";
  }
  if (type === "balance_reset") {
    return "bg-warning/15 text-warning";
  }
  return delta >= 0 ? "bg-positive/15 text-positive" : "bg-danger/15 text-danger";
}

function deltaClass(type: ActivityType, delta: number): string {
  if (type === "role_swapped") {
    return "text-accent";
  }
  if (type === "makeup_cleared" && delta === 0) {
    return "text-positive";
  }
  if (delta > 0) {
    return "text-positive";
  }
  if (delta < 0) {
    return "text-danger";
  }
  return "text-ink-muted";
}

function formatTimestamp(ms: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

function formatDelta(type: ActivityType, delta: number): string {
  if (type === "role_swapped") {
    return "Swapped";
  }
  if (type === "makeup_cleared" && delta === 0) {
    return "Cleared";
  }
  return delta > 0
    ? `+${delta} ${props.profile.currencyEmoji}`
    : `${delta} ${props.profile.currencyEmoji}`;
}
</script>

<template>
  <div class="space-y-4">
    <WeeklyRecapCard v-if="weeklyRecap.hasActivity" :recap="weeklyRecap" :profile="profile" />

    <AppCard class="space-y-4">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <History class="h-4 w-4 text-accent" />
          <h2 class="text-sm font-semibold text-ink">History</h2>
        </div>
        <AppButton variant="ghost" size="sm" :disabled="loading" @click="emit('refresh')">
          <RefreshCw :class="['h-3.5 w-3.5', loading ? 'animate-spin' : '']" />
        </AppButton>
      </div>

      <p v-if="items.length === 0 && !loading" class="py-6 text-center text-xs text-ink-subtle">
        No history yet. Completed tasks, bonuses, deductions, and rewards will show up here.
      </p>

      <ul v-else class="divide-y divide-border">
        <li
          v-for="item in items"
          :key="item.entry.id"
          data-testid="activity-item"
          class="space-y-2 py-3 first:pt-0 last:pb-0"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="flex min-w-0 items-start gap-2.5">
              <div
                :class="[
                  'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                  badgeClass(item.entry.entryType, item.entry.delta),
                ]"
              >
                <ArrowLeftRight v-if="item.entry.entryType === 'role_swapped'" class="h-4 w-4" />
                <RotateCcw v-else-if="item.entry.entryType === 'balance_reset'" class="h-4 w-4" />
                <ArrowUpRight v-else-if="item.entry.delta >= 0" class="h-4 w-4" />
                <ArrowDownLeft v-else class="h-4 w-4" />
              </div>
              <div class="min-w-0">
                <p class="text-sm font-medium text-ink">{{ titleForType(item.entry.entryType) }}</p>
                <p v-if="item.note !== null" class="mt-0.5 text-xs break-words text-ink-muted">
                  {{ item.note }}
                </p>
                <p class="mt-1 text-xs text-ink-subtle">
                  {{ actorName(item.entry.actorSlot) }} &middot;
                  {{ formatTimestamp(item.entry.createdAt) }}
                </p>
              </div>
            </div>

            <div class="shrink-0 text-right tabular-nums">
              <p :class="['text-sm font-bold', deltaClass(item.entry.entryType, item.entry.delta)]">
                {{ formatDelta(item.entry.entryType, item.entry.delta) }}
              </p>
              <p class="mt-0.5 text-xs text-ink-subtle">Bal {{ item.entry.balanceAfter }}</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pl-10">
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                v-for="emoji in ACTIVITY_REACTIONS"
                :key="emoji"
                type="button"
                data-testid="activity-reaction-button"
                :aria-pressed="hasMyReaction(item.entry, emoji)"
                :aria-label="reactionAriaLabel(item.entry, emoji)"
                :title="reactionAriaLabel(item.entry, emoji)"
                :disabled="offline"
                :class="[
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition disabled:opacity-50',
                  hasMyReaction(item.entry, emoji)
                    ? 'border-accent bg-accent-soft font-medium text-accent'
                    : reactorsFor(item.entry, emoji).length > 0
                      ? 'border-border bg-surface-muted text-ink'
                      : 'border-border/70 bg-surface text-ink-subtle hover:border-border hover:text-ink',
                ]"
                @click="emit('react', { entryId: item.entry.id, reaction: emoji })"
              >
                <span>{{ emoji }}</span>
                <span
                  v-if="reactorsFor(item.entry, emoji).length > 0"
                  class="text-[11px] leading-none"
                >
                  {{ reactorSummary(item.entry, emoji) }}
                </span>
              </button>
            </div>

            <AppButton
              v-if="item.entry.id === latestReversibleEntryId"
              variant="ghost"
              size="sm"
              data-testid="reverse-adjustment-button"
              :disabled="busy || offline"
              @click="emit('reverseAdjustment', item)"
            >
              <RotateCcw class="mr-1 h-3 w-3" />
              Reverse
            </AppButton>
          </div>
        </li>
      </ul>

      <AppButton
        v-if="hasMore"
        variant="secondary"
        size="sm"
        block
        :disabled="loading"
        @click="emit('loadMore')"
      >
        {{ loading ? "Loading..." : "Load older activity" }}
      </AppButton>
    </AppCard>
  </div>
</template>
