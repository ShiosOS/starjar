<script setup lang="ts">
import {
  Archive,
  Check,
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
import type {
  ActivityEntry,
  ActivityReaction,
} from "../../../shared/domain/activity/activity-entry";
import {
  earnerDisplayName,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import { formatRecurrenceSummary } from "../../../shared/domain/quests/recurrence";
import type { DecryptedActivityItem, DecryptedQuestItem } from "../../application/ports";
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
const earnerName = computed(() => earnerDisplayName(props.profile, props.household.assignerSlot));

const pendingItems = computed(() =>
  props.items.filter((item) => item.quest.status === "pending_approval"),
);
const openItems = computed(() => props.items.filter((item) => item.quest.status === "open"));
const completedItems = computed(() =>
  props.items.filter((item) => item.quest.status === "completed"),
);

const doneFractionLabel = computed(() => {
  const total = openItems.value.length + completedItems.value.length + pendingItems.value.length;
  if (total === 0) {
    return "0";
  }
  return `${completedItems.value.length} of ${total}`;
});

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
      class="flex items-center gap-2 rounded-[14px] border border-warning-border/40 bg-warning-soft px-4 py-2.5 text-xs font-medium text-warning"
    >
      <Pause class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Pause mode is on &middot; Recurring task streaks are protected</span>
    </div>

    <!-- Organizer Needs you cards / Earner Waiting list -->
    <section v-if="pendingItems.length > 0" data-starjar-approval class="space-y-3">
      <div class="flex items-baseline justify-between gap-2">
        <h2 class="text-[22px] font-bold tracking-tight text-ink">
          {{ isAssigner ? "Needs you" : "Waiting" }}
        </h2>
        <span class="text-xs font-semibold text-ink-subtle tabular-nums">
          {{ pendingItems.length }}
        </span>
      </div>

      <TransitionGroup v-if="isAssigner" tag="ul" name="sj-ledger" class="space-y-3">
        <li
          v-for="item in pendingItems"
          :key="item.quest.id"
          data-testid="quest-pending-item"
          class="space-y-3 rounded-[20px] bg-accent-soft p-4"
        >
          <div>
            <p class="text-xs font-semibold text-accent">{{ earnerName }} finished</p>
            <div class="mt-1 flex items-baseline justify-between gap-3">
              <p class="text-lg font-bold tracking-tight text-ink">{{ item.payload.title }}</p>
              <span class="shrink-0 text-sm font-bold text-accent tabular-nums">
                +{{ item.quest.points }}
              </span>
            </div>
            <p v-if="item.pendingNote !== null" class="mt-1.5 text-sm text-ink-muted">
              "{{ item.pendingNote }}"
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <AppButton
              variant="primary"
              size="sm"
              class="min-h-10 flex-1"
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
              class="min-h-10 border-transparent bg-surface"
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
              class="min-h-10 border-transparent bg-surface"
              :disabled="busy || offline"
              @click="emit('openReject', item)"
            >
              <RotateCcw class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Send back
            </AppButton>
          </div>
        </li>
      </TransitionGroup>

      <TransitionGroup v-else tag="ul" name="sj-ledger" class="divide-y divide-border">
        <li
          v-for="item in pendingItems"
          :key="item.quest.id"
          data-testid="quest-pending-item"
          class="flex items-center gap-3.5 py-3.5"
        >
          <span class="sj-check-circle sj-check-wait" aria-hidden="true">
            <Clock class="h-3 w-3 text-accent" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-[16px] font-medium text-ink">{{ item.payload.title }}</p>
            <p class="mt-0.5 text-xs font-medium text-accent">
              Waiting for {{ profile.assignerRoleLabel }}
              <span v-if="item.pendingNote !== null" class="text-ink-muted">
                &middot; "{{ item.pendingNote }}"
              </span>
            </p>
          </div>
          <span
            class="shrink-0 rounded-xl bg-accent-soft px-2.5 py-1 text-sm font-semibold text-ink tabular-nums"
          >
            +{{ item.quest.points }}
          </span>
        </li>
      </TransitionGroup>
    </section>

    <!-- Today's Open + Completed Tasks -->
    <section class="space-y-2">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <div class="flex items-baseline gap-2.5">
          <h2 class="text-[22px] font-bold tracking-tight text-ink">
            {{ isAssigner ? `${earnerName}'s day` : "Today" }}
          </h2>
          <span class="text-xs font-medium text-ink-subtle tabular-nums">
            {{ doneFractionLabel }}
          </span>
        </div>
        <AppButton
          v-if="isAssigner"
          variant="primary"
          size="sm"
          :disabled="busy || offline"
          @click="emit('openCreate')"
        >
          <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          New task
        </AppButton>
      </div>

      <div v-if="loading && openItems.length === 0" class="space-y-3 py-2" aria-busy="true">
        <div v-for="n in 3" :key="n" class="h-14 animate-pulse rounded-2xl bg-surface-muted" />
      </div>

      <div
        v-else-if="
          openItems.length === 0 && completedItems.length === 0 && pendingItems.length === 0
        "
        class="rounded-[20px] border border-border bg-surface-card px-5 py-8 text-center"
      >
        <p class="text-base font-bold text-ink">Nothing scheduled yet</p>
        <p class="mt-1 text-xs text-ink-muted">
          <template v-if="isAssigner"> Select <strong>New task</strong> to add one. </template>
          <template v-else>Tasks added by {{ profile.assignerRoleLabel }} show up here.</template>
        </p>
      </div>

      <p
        v-else-if="openItems.length === 0"
        class="border-b border-border py-5 text-center text-xs text-ink-subtle"
      >
        All open tasks are done.
      </p>

      <TransitionGroup
        v-if="openItems.length > 0"
        tag="ul"
        name="sj-ledger"
        class="divide-y divide-border"
      >
        <li
          v-for="item in openItems"
          :key="item.quest.id"
          data-testid="quest-item"
          class="space-y-2 py-3.5"
        >
          <div class="flex items-center gap-3.5">
            <button
              v-if="!isAssigner"
              type="button"
              data-testid="quest-complete-button"
              :aria-label="`Complete ${item.payload.title}`"
              :disabled="busy"
              class="sj-check-circle shrink-0 hover:border-accent hover:bg-accent-soft/50 active:scale-90 disabled:opacity-50"
              @click="emit('complete', item)"
            />

            <div class="min-w-0 flex-1">
              <p class="text-[16.5px] leading-snug font-medium break-words text-ink">
                {{ item.payload.title }}
              </p>
              <p
                v-if="item.payload.description.length > 0"
                class="mt-0.5 text-xs leading-relaxed break-words text-ink-muted"
              >
                {{ item.payload.description }}
              </p>
              <div class="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-ink-subtle">
                <span class="inline-flex items-center gap-1">
                  <Repeat class="h-3 w-3 text-accent" aria-hidden="true" />
                  {{ formatRecurrenceSummary(item.quest.recurrence) }}
                </span>
                <span
                  v-if="item.quest.requiresApproval"
                  class="inline-flex items-center gap-1 font-medium text-warning"
                >
                  <ShieldCheck class="h-3 w-3" aria-hidden="true" />
                  Checks first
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
            </div>

            <div class="flex shrink-0 items-center gap-1.5">
              <button
                v-if="!isAssigner"
                type="button"
                data-testid="quest-complete-note-button"
                :aria-label="`Add note for ${item.payload.title}`"
                :disabled="busy"
                class="flex h-8 w-8 items-center justify-center rounded-xl text-ink-subtle transition hover:bg-surface-muted hover:text-ink disabled:opacity-50"
                @click="emit('openComplete', item)"
              >
                <MessageSquare class="h-4 w-4" aria-hidden="true" />
              </button>

              <span
                class="rounded-xl bg-accent-soft px-2.5 py-1 text-sm font-semibold text-ink tabular-nums"
              >
                +{{ item.quest.points }}
              </span>
            </div>
          </div>

          <p
            v-if="item.lastRejectionNote !== null"
            data-testid="quest-rejection-note"
            class="rounded-[14px] border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger"
          >
            {{ profile.assignerRoleLabel }} feedback: {{ item.lastRejectionNote }}
          </p>

          <div v-if="isAssigner" class="flex items-center justify-end gap-1 pt-0.5">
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
        </li>
      </TransitionGroup>

      <TransitionGroup
        v-if="completedItems.length > 0"
        tag="ul"
        name="sj-ledger"
        class="divide-y divide-border border-t border-border"
      >
        <li
          v-for="item in completedItems"
          :key="item.quest.id"
          data-testid="quest-completed-item"
          class="space-y-2 py-3"
        >
          <div class="flex items-center gap-3.5">
            <span class="sj-check-coin" aria-hidden="true">
              <Check class="h-3.5 w-3.5 stroke-[2.6]" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-[16px] font-medium text-ink-muted">
                {{ item.payload.title }}
              </p>
              <p class="mt-0.5 text-xs text-ink-subtle">
                {{ formatRecurrenceSummary(item.quest.recurrence) }}
              </p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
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
              <span class="text-sm font-medium text-ink-subtle tabular-nums">
                +{{ item.quest.points }}
              </span>
            </div>
          </div>

          <div v-if="item.lastApprovalNote !== null" class="space-y-1.5 pl-9.5">
            <p
              data-testid="quest-approval-note"
              class="flex items-start gap-1.5 rounded-[14px] border border-positive/30 bg-positive-soft px-3 py-2 text-xs text-positive"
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
