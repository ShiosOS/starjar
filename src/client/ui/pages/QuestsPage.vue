<script setup lang="ts">
import {
  Archive,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Flame,
  Heart,
  MessageSquare,
  Pause,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  ShieldCheck,
} from "@lucide/vue";
import { computed, ref } from "vue";
import type { DecryptedActivityItem, DecryptedQuestItem } from "../../application/ports";
import type {
  ActivityEntry,
  ActivityReaction,
} from "../../../shared/domain/activity/activity-entry";
import type {
  HouseholdProfile,
  HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import { formatRecurrenceSummary } from "../../../shared/domain/quests/recurrence";
import ActivityReactionBar from "../components/ActivityReactionBar.vue";
import AppButton from "../components/ui/AppButton.vue";

const props = defineProps<{
  currentSlot: MemberSlot;
  currentMemberId?: string;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  items: readonly DecryptedQuestItem[];
  activityItems: readonly DecryptedActivityItem[];
  loading: boolean;
  busy: boolean;
  offline: boolean;
}>();

const emit = defineEmits<{
  openCreate: [];
  openEdit: [item: DecryptedQuestItem];
  archive: [questId: string];
  complete: [item: DecryptedQuestItem];
  openComplete: [item: DecryptedQuestItem];
  approve: [item: DecryptedQuestItem];
  openApproveNote: [item: DecryptedQuestItem];
  openReject: [item: DecryptedQuestItem];
  react: [payload: { entryId: string; reaction: ActivityReaction }];
}>();

const confirmingArchiveId = ref<string | null>(null);

function confirmArchive(questId: string): void {
  confirmingArchiveId.value = null;
  emit("archive", questId);
}

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
const isPaused = computed(() => props.household.pausedAt !== null);

const pendingItems = computed(() =>
  props.items.filter((item) => item.quest.status === "pending_approval"),
);
const openItems = computed(() => props.items.filter((item) => item.quest.status === "open"));
const completedItems = computed(() =>
  props.items.filter((item) => item.quest.status === "completed"),
);

const latestApprovalEntryByQuestId = computed(() => {
  const map = new Map<string, ActivityEntry>();
  for (const activity of props.activityItems) {
    if (
      activity.entry.entryType === "quest_approved" &&
      activity.entry.refId !== null &&
      !map.has(activity.entry.refId)
    ) {
      map.set(activity.entry.refId, activity.entry);
    }
  }
  return map;
});

function approvalEntryFor(questId: string): ActivityEntry | undefined {
  return latestApprovalEntryByQuestId.value.get(questId);
}
</script>

<template>
  <div class="space-y-6">
    <div
      v-if="isPaused"
      data-testid="quests-paused-notice"
      class="flex items-center gap-2 rounded-md border border-warning-border/40 bg-warning-soft px-3.5 py-2.5 text-xs text-warning"
    >
      <Pause class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Pause mode is on &middot; Recurring task streaks are protected</span>
    </div>

    <section v-if="pendingItems.length > 0" data-starjar-approval class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Clock class="h-4 w-4 text-warning" aria-hidden="true" />
          <h2 class="text-sm font-semibold text-ink">Waiting</h2>
          <span class="text-xs font-medium text-ink-subtle tabular-nums">
            {{ pendingItems.length }}
          </span>
        </div>
      </div>

      <TransitionGroup
        tag="ul"
        name="sj-ledger"
        class="divide-y divide-border border-y border-border"
      >
        <li
          v-for="item in pendingItems"
          :key="item.quest.id"
          data-testid="quest-pending-item"
          class="space-y-2.5 py-3.5"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <p class="text-sm font-medium text-ink">{{ item.payload.title }}</p>
              <p
                v-if="item.pendingNote !== null"
                class="flex items-start gap-1.5 rounded-md border border-border bg-surface-card px-2.5 py-2 text-xs text-ink-muted"
              >
                <MessageSquare class="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span class="break-words">{{ item.pendingNote }}</span>
              </p>
            </div>
            <span class="shrink-0 text-sm font-semibold text-warning tabular-nums">
              +{{ item.quest.points }} {{ profile.currencyEmoji }}
            </span>
          </div>

          <div v-if="isAssigner" class="flex flex-wrap items-center gap-2">
            <AppButton
              variant="primary"
              size="sm"
              class="flex-1"
              :disabled="busy"
              @click="emit('approve', item)"
            >
              <Check class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Approve +{{ item.quest.points }}
            </AppButton>
            <AppButton
              variant="secondary"
              size="sm"
              data-testid="quest-approve-note-button"
              :aria-label="`Approve ${item.payload.title} with note`"
              :disabled="busy"
              @click="emit('openApproveNote', item)"
            >
              <MessageSquare class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Note
            </AppButton>
            <AppButton
              variant="secondary"
              size="sm"
              :disabled="busy || offline"
              @click="emit('openReject', item)"
            >
              <RotateCcw class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Send back
            </AppButton>
          </div>
          <p v-else class="text-xs text-warning">Waiting for {{ profile.assignerRoleLabel }}</p>
        </li>
      </TransitionGroup>
    </section>

    <section class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <CheckSquare class="h-4 w-4 text-accent" aria-hidden="true" />
          <h2 class="text-sm font-semibold text-ink">Tasks</h2>
          <span class="text-xs font-medium text-ink-subtle tabular-nums">
            {{ openItems.length }}
          </span>
        </div>
        <div v-if="isAssigner" class="flex flex-wrap items-center gap-1.5">
          <AppButton
            variant="primary"
            size="sm"
            :disabled="busy || offline"
            @click="emit('openCreate')"
          >
            <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            New task
          </AppButton>
        </div>
      </div>

      <div
        v-if="loading && openItems.length === 0"
        class="space-y-3 border-y border-border py-3"
        aria-busy="true"
      >
        <div v-for="n in 3" :key="n" class="h-16 animate-pulse rounded-md bg-surface-muted" />
      </div>

      <p
        v-else-if="openItems.length === 0"
        class="border-y border-border py-7 text-center text-xs text-ink-subtle"
      >
        <template v-if="items.length === 0">
          <template v-if="isAssigner">
            No tasks yet. Select <strong>New task</strong> to add one.
          </template>
          <template v-else>No open tasks right now.</template>
        </template>
        <template v-else>All open tasks are done.</template>
      </p>

      <TransitionGroup
        v-else
        tag="ul"
        name="sj-ledger"
        class="divide-y divide-border border-y border-border"
      >
        <li
          v-for="item in openItems"
          :key="item.quest.id"
          data-testid="quest-item"
          class="space-y-2.5 py-3.5"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <p class="text-sm font-medium break-words text-ink">{{ item.payload.title }}</p>
              <p
                v-if="item.payload.description.length > 0"
                class="text-xs leading-relaxed break-words text-ink-muted"
              >
                {{ item.payload.description }}
              </p>
            </div>
            <span class="shrink-0 text-sm font-semibold text-positive tabular-nums">
              +{{ item.quest.points }} {{ profile.currencyEmoji }}
            </span>
          </div>

          <p
            v-if="item.lastRejectionNote !== null"
            data-testid="quest-rejection-note"
            class="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger"
          >
            {{ profile.assignerRoleLabel }} feedback: {{ item.lastRejectionNote }}
          </p>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div class="flex flex-wrap items-center gap-3 text-xs text-ink-subtle">
              <span class="inline-flex items-center gap-1">
                <Repeat class="h-3 w-3 text-accent" aria-hidden="true" />
                {{ formatRecurrenceSummary(item.quest.recurrence) }}
              </span>
              <span
                v-if="item.quest.requiresApproval"
                class="inline-flex items-center gap-1 font-medium text-warning"
              >
                <ShieldCheck class="h-3 w-3" aria-hidden="true" />
                Approval
              </span>
              <span
                v-if="item.quest.streakCount > 0"
                data-testid="quest-streak-pill"
                :class="[
                  'inline-flex items-center gap-1 font-semibold tabular-nums',
                  isPaused ? 'text-warning' : 'text-accent',
                ]"
              >
                <Flame class="h-3 w-3" aria-hidden="true" />
                {{ item.quest.streakCount }}
                <span v-if="isPaused" class="font-medium">&middot; Frozen</span>
              </span>
            </div>

            <div v-if="isAssigner" class="ml-auto flex items-center gap-1">
              <template v-if="confirmingArchiveId === item.quest.id">
                <AppButton
                  variant="danger"
                  size="sm"
                  :disabled="busy || offline"
                  @click="confirmArchive(item.quest.id)"
                >
                  Archive
                </AppButton>
                <AppButton variant="ghost" size="sm" @click="confirmingArchiveId = null">
                  Cancel
                </AppButton>
              </template>
              <template v-else>
                <AppButton
                  variant="ghost"
                  size="sm"
                  :aria-label="`Edit ${item.payload.title}`"
                  :disabled="busy || offline"
                  @click="emit('openEdit', item)"
                >
                  <Pencil class="h-3.5 w-3.5" aria-hidden="true" />
                </AppButton>
                <AppButton
                  variant="ghost"
                  size="sm"
                  :aria-label="`Archive ${item.payload.title}`"
                  :disabled="busy || offline"
                  @click="confirmingArchiveId = item.quest.id"
                >
                  <Archive class="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                </AppButton>
              </template>
            </div>
            <div v-else class="ml-auto flex items-center gap-1.5">
              <AppButton
                variant="ghost"
                size="sm"
                data-testid="quest-complete-note-button"
                :aria-label="`Add note for ${item.payload.title}`"
                :disabled="busy"
                @click="emit('openComplete', item)"
              >
                <MessageSquare class="h-3.5 w-3.5" aria-hidden="true" />
              </AppButton>
              <AppButton
                variant="primary"
                size="sm"
                data-testid="quest-complete-button"
                :aria-label="`Complete ${item.payload.title}`"
                :disabled="busy"
                @click="emit('complete', item)"
              >
                <Check class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {{ item.quest.requiresApproval ? "Submit" : "Complete" }}
              </AppButton>
            </div>
          </div>
        </li>
      </TransitionGroup>
    </section>

    <section v-if="completedItems.length > 0" class="space-y-3">
      <div class="flex items-center gap-2">
        <CheckCircle2 class="h-4 w-4 text-positive" aria-hidden="true" />
        <h2 class="text-sm font-semibold text-ink">Completed this cycle</h2>
        <span class="text-xs font-medium text-ink-subtle tabular-nums">
          {{ completedItems.length }}
        </span>
      </div>

      <TransitionGroup
        tag="ul"
        name="sj-ledger"
        class="divide-y divide-border border-y border-border"
      >
        <li
          v-for="item in completedItems"
          :key="item.quest.id"
          data-testid="quest-completed-item"
          class="space-y-2 py-3 opacity-80"
        >
          <div class="flex items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-ink-muted line-through">
                {{ item.payload.title }}
              </p>
              <p class="mt-0.5 text-xs text-ink-subtle">
                {{ formatRecurrenceSummary(item.quest.recurrence) }}
              </p>
            </div>
            <div class="flex shrink-0 items-center gap-2.5">
              <span
                v-if="item.quest.streakCount > 0"
                data-testid="quest-streak-pill"
                :class="[
                  'inline-flex items-center gap-1 text-xs font-semibold tabular-nums',
                  isPaused ? 'text-warning' : 'text-accent',
                ]"
              >
                <Flame class="h-3 w-3" aria-hidden="true" />
                {{ item.quest.streakCount }}
                <span v-if="isPaused" class="font-medium">&middot; Frozen</span>
              </span>
              <span class="text-xs font-semibold text-positive tabular-nums">
                +{{ item.quest.points }} {{ profile.currencyEmoji }}
              </span>
            </div>
          </div>

          <div v-if="item.lastApprovalNote !== null" class="space-y-1.5">
            <p
              data-testid="quest-approval-note"
              class="flex items-start gap-1.5 rounded-md border border-positive/30 bg-positive-soft px-3 py-2 text-xs text-positive"
            >
              <Heart class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span class="break-words">
                <strong>{{ profile.assignerRoleLabel }}:</strong> {{ item.lastApprovalNote }}
              </span>
            </p>
            <ActivityReactionBar
              :entry="approvalEntryFor(item.quest.id) ?? null"
              :current-slot="currentSlot"
              :current-member-id="currentMemberId"
              :profile="profile"
              :disabled="offline"
              @react="emit('react', $event)"
            />
          </div>
        </li>
      </TransitionGroup>
    </section>
  </div>
</template>
