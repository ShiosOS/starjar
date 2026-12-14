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
import type {
  ActivityEntry,
  ActivityReaction,
  ActivityType,
} from "../../../shared/domain/activity/activity-entry";
import type { WeeklyRecapSummary } from "../../../shared/domain/activity/weekly-recap";
import {
  earnerDisplayName,
  memberDisplayName,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import {
  isJarOrganizerRole,
  type InstanceMember,
  type JarMember,
} from "../../../shared/domain/jars/jar";
import { assertNever } from "../../../shared/domain/shared/exhaustive";
import ActivityReactionBar from "../components/ActivityReactionBar.vue";
import WeeklyRecapCard from "../components/WeeklyRecapCard.vue";
import AppButton from "../components/ui/AppButton.vue";

const props = defineProps<{
  currentSlot: MemberSlot;
  household: HouseholdSnapshot;
  items: readonly DecryptedActivityItem[];
  hasMore: boolean;
  loading: boolean;
  busy: boolean;
  offline: boolean;
  readOnly?: boolean;
  profile: HouseholdProfile;
  weeklyRecap: WeeklyRecapSummary;
  jarMembers?: readonly JarMember[] | undefined;
  instanceMembers?: readonly InstanceMember[] | undefined;
  currentMemberId?: string | undefined;
  currentMemberEmail?: string | undefined;
}>();

const emit = defineEmits<{
  loadMore: [];
  refresh: [];
  reverseAdjustment: [item: DecryptedActivityItem];
  react: [payload: { entryId: string; reaction: ActivityReaction }];
}>();

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
const hasMultipleOrganizers = computed(
  () => (props.jarMembers ?? []).filter((member) => isJarOrganizerRole(member.role)).length > 1,
);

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

function actorName(entry: ActivityEntry): string {
  if (
    entry.actorMemberId === undefined ||
    props.jarMembers === undefined ||
    props.jarMembers.length === 0
  ) {
    return memberDisplayName(props.profile, entry.actorSlot);
  }
  const jarMember = props.jarMembers.find((member) => member.memberId === entry.actorMemberId);
  if (jarMember?.role === "earner") {
    return earnerDisplayName(props.profile, props.household.assignerSlot);
  }
  if (jarMember?.role === "owner" && !hasMultipleOrganizers.value) {
    return memberDisplayName(props.profile, entry.actorSlot);
  }
  const directoryMember = props.instanceMembers?.find(
    (member) => member.id === entry.actorMemberId,
  );
  if (directoryMember !== undefined) {
    return directoryMember.email;
  }
  if (
    props.currentMemberId !== undefined &&
    entry.actorMemberId === props.currentMemberId &&
    props.currentMemberEmail !== undefined
  ) {
    return props.currentMemberEmail;
  }
  if (jarMember?.role === "owner") {
    return `${props.profile.assignerRoleLabel}, Owner`;
  }
  if (jarMember?.role === "organizer") {
    return `Co-${props.profile.assignerRoleLabel}`;
  }
  return "Former Co-Organizer";
}

function titleForType(type: ActivityType): string {
  switch (type) {
    case "bonus_awarded":
      return "Bonus awarded";
    case "points_deducted":
      return "Points deducted";
    case "quest_completed":
      return "Task completed";
    case "quest_approved":
      return "Task approved";
    case "reward_redeemed":
      return "Reward redeemed";
    case "reward_refunded":
      return "Reward refunded";
    case "role_swapped":
      return "Roles swapped";
    case "balance_reset":
      return "Balance reset";
    default:
      return assertNever(type, "Unhandled activity entry type");
  }
}

function iconColorClass(type: ActivityType, delta: number): string {
  if (type === "role_swapped") {
    return "text-accent";
  }
  if (type === "balance_reset") {
    return "text-warning";
  }
  return delta >= 0 ? "text-positive" : "text-danger";
}

function deltaClass(type: ActivityType, delta: number): string {
  if (type === "role_swapped") {
    return "text-accent";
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
  return delta > 0
    ? `+${delta} ${props.profile.currencyEmoji}`
    : `${delta} ${props.profile.currencyEmoji}`;
}
</script>

<template>
  <div class="space-y-6">
    <WeeklyRecapCard v-if="weeklyRecap.hasActivity" :recap="weeklyRecap" :profile="profile" />

    <section class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <History class="h-4 w-4 text-accent" aria-hidden="true" />
          <h2 class="text-sm font-semibold text-ink">History</h2>
        </div>
        <AppButton
          variant="ghost"
          size="sm"
          aria-label="Refresh history"
          :disabled="loading"
          @click="emit('refresh')"
        >
          <RefreshCw :class="['h-3.5 w-3.5', loading ? 'animate-spin' : '']" aria-hidden="true" />
        </AppButton>
      </div>

      <div
        v-if="loading && items.length === 0"
        class="space-y-3 border-y border-border py-3"
        aria-busy="true"
      >
        <div v-for="n in 4" :key="n" class="h-14 animate-pulse rounded-md bg-surface-muted" />
      </div>

      <p
        v-else-if="items.length === 0"
        class="border-y border-border py-7 text-center text-xs text-ink-subtle"
      >
        No history yet. Completed tasks, bonuses, deductions, and rewards will show up here.
      </p>

      <TransitionGroup
        v-else
        tag="ul"
        name="sj-ledger"
        class="divide-y divide-border border-y border-border"
      >
        <li
          v-for="item in items"
          :key="item.entry.id"
          data-testid="activity-item"
          class="space-y-2 py-3.5"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="flex min-w-0 items-start gap-2.5">
              <div
                :class="[
                  'mt-0.5 flex h-5 w-4 shrink-0 items-center justify-center',
                  iconColorClass(item.entry.entryType, item.entry.delta),
                ]"
                aria-hidden="true"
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
                  {{ actorName(item.entry) }} &middot;
                  {{ formatTimestamp(item.entry.createdAt) }}
                </p>
              </div>
            </div>

            <div class="shrink-0 text-right tabular-nums">
              <p
                :class="[
                  'text-sm font-semibold',
                  deltaClass(item.entry.entryType, item.entry.delta),
                ]"
              >
                {{ formatDelta(item.entry.entryType, item.entry.delta) }}
              </p>
              <p class="mt-0.5 text-xs text-ink-subtle">Balance {{ item.entry.balanceAfter }}</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pl-6.5">
            <ActivityReactionBar
              :entry="item.entry"
              :current-slot="currentSlot"
              :current-member-id="currentMemberId"
              :profile="profile"
              :disabled="offline || readOnly === true"
              @react="emit('react', $event)"
            />

            <AppButton
              v-if="item.entry.id === latestReversibleEntryId"
              variant="ghost"
              size="sm"
              data-testid="reverse-adjustment-button"
              :disabled="busy || offline || readOnly === true"
              @click="emit('reverseAdjustment', item)"
            >
              <RotateCcw class="mr-1 h-3 w-3" aria-hidden="true" />
              Reverse
            </AppButton>
          </div>
        </li>
      </TransitionGroup>

      <AppButton
        v-if="hasMore"
        variant="secondary"
        size="sm"
        block
        :disabled="loading"
        @click="emit('loadMore')"
      >
        {{ loading ? "Loading..." : "Load older history" }}
      </AppButton>
    </section>
  </div>
</template>
