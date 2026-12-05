<script setup lang="ts">
import {
  Archive,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Flame,
  Heart,
  ListChecks,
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
  DecryptedActivityItem,
  DecryptedMakeupItem,
  DecryptedQuestItem,
} from "../../application/ports";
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
import AppCard from "../components/ui/AppCard.vue";

const props = defineProps<{
  currentSlot: MemberSlot;
  currentMemberId?: string;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  items: readonly DecryptedQuestItem[];
  makeups: readonly DecryptedMakeupItem[];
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
  openCreateMakeup: [];
  submitMakeupDone: [item: DecryptedMakeupItem];
  openMakeupDoneNote: [item: DecryptedMakeupItem];
  signOffMakeup: [item: DecryptedMakeupItem];
  openSendBackMakeup: [item: DecryptedMakeupItem];
  react: [payload: { entryId: string; reaction: ActivityReaction }];
}>();

const confirmingArchiveId = ref<string | null>(null);

function confirmArchive(questId: string): void {
  confirmingArchiveId.value = null;
  emit("archive", questId);
}

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
const isPaused = computed(() => props.household.pausedAt !== null);

const activeMakeups = computed(() =>
  props.makeups.filter((item) => item.makeup.status !== "cleared"),
);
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
  <div class="space-y-4">
    <div
      v-if="isPaused"
      data-testid="quests-paused-notice"
      class="flex items-center gap-2 rounded-2xl border border-warning-border/40 bg-warning-soft px-3.5 py-2.5 text-xs text-warning"
    >
      <Pause class="h-3.5 w-3.5 shrink-0" />
      <span>Pause mode is on &middot; Recurring task streaks are protected</span>
    </div>
    <AppCard
      v-if="activeMakeups.length > 0"
      data-testid="makeups-pinned-section"
      class="space-y-3 border-accent/40"
    >
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <ListChecks class="h-4 w-4 text-accent" />
          <h2 class="text-sm font-semibold text-ink">Make-ups</h2>
          <span
            class="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums"
          >
            {{ activeMakeups.length }}
          </span>
        </div>
      </div>

      <ul class="space-y-3">
        <li
          v-for="item in activeMakeups"
          :key="item.makeup.id"
          data-testid="makeup-item"
          class="space-y-3 rounded-2xl border border-border bg-surface p-3.5"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <p class="text-sm font-semibold text-ink">{{ item.payload.title }}</p>
              <p
                v-if="item.payload.detail.length > 0"
                class="text-xs leading-relaxed break-words text-ink-muted"
              >
                {{ item.payload.detail }}
              </p>
              <p
                v-if="item.pendingNote !== null"
                class="flex items-start gap-1.5 rounded-xl bg-surface-card px-2.5 py-2 text-xs text-ink-muted"
              >
                <MessageSquare class="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                <span class="break-words">{{ item.pendingNote }}</span>
              </p>
            </div>
            <span
              v-if="item.makeup.pointsRestored > 0"
              class="shrink-0 rounded-full bg-positive/15 px-2.5 py-1 text-xs font-bold text-positive tabular-nums"
            >
              +{{ item.makeup.pointsRestored }} {{ profile.currencyEmoji }}
            </span>
            <span
              v-else
              class="shrink-0 rounded-full bg-surface-card px-2.5 py-1 text-xs font-medium text-ink-subtle"
            >
              Follow-up
            </span>
          </div>

          <p
            v-if="item.lastFeedbackNote !== null"
            data-testid="makeup-feedback-note"
            class="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {{ profile.assignerRoleLabel }} feedback: {{ item.lastFeedbackNote }}
          </p>

          <template v-if="item.makeup.status === 'pending_signoff'">
            <div v-if="isAssigner" class="flex flex-wrap items-center gap-2">
              <AppButton
                variant="primary"
                size="sm"
                class="flex-1"
                data-testid="makeup-sign-off-button"
                :disabled="busy || offline"
                @click="emit('signOffMakeup', item)"
              >
                <Check class="mr-1 h-3.5 w-3.5" />
                {{
                  item.makeup.pointsRestored > 0
                    ? `Sign off +${item.makeup.pointsRestored}`
                    : "Sign off"
                }}
              </AppButton>
              <AppButton
                variant="secondary"
                size="sm"
                data-testid="makeup-send-back-button"
                :disabled="busy || offline"
                @click="emit('openSendBackMakeup', item)"
              >
                <RotateCcw class="mr-1 h-3.5 w-3.5" />
                Send back
              </AppButton>
            </div>
            <p v-else class="text-xs text-warning">
              Waiting for {{ profile.assignerRoleLabel }} sign-off
            </p>
          </template>

          <template v-else>
            <div v-if="!isAssigner" class="flex items-center gap-2">
              <AppButton
                variant="primary"
                size="sm"
                class="flex-1"
                data-testid="makeup-done-button"
                :aria-label="`Mark ${item.payload.title} done`"
                :disabled="busy || offline"
                @click="emit('submitMakeupDone', item)"
              >
                <Check class="mr-1 h-3.5 w-3.5" />
                Done
              </AppButton>
              <AppButton
                variant="secondary"
                size="sm"
                data-testid="makeup-done-note-button"
                :aria-label="`Add note for ${item.payload.title}`"
                :disabled="busy || offline"
                @click="emit('openMakeupDoneNote', item)"
              >
                <MessageSquare class="mr-1 h-3.5 w-3.5" />
                Note
              </AppButton>
            </div>
            <p v-else class="text-xs text-ink-subtle">
              Waiting for {{ profile.earnerRoleLabel }} to finish
            </p>
          </template>
        </li>
      </ul>
    </AppCard>

    <AppCard
      v-if="pendingItems.length > 0"
      data-starjar-approval
      class="space-y-3 border-warning/40"
    >
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Clock class="h-4 w-4 text-warning" />
          <h2 class="text-sm font-semibold text-ink">Waiting</h2>
          <span
            class="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning tabular-nums"
          >
            {{ pendingItems.length }}
          </span>
        </div>
      </div>

      <ul class="space-y-3">
        <li
          v-for="item in pendingItems"
          :key="item.quest.id"
          data-testid="quest-pending-item"
          class="space-y-3 rounded-2xl border border-warning/30 bg-surface p-3.5"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <p class="text-sm font-semibold text-ink">{{ item.payload.title }}</p>
              <p
                v-if="item.pendingNote !== null"
                class="flex items-start gap-1.5 rounded-xl bg-surface-card px-2.5 py-2 text-xs text-ink-muted"
              >
                <MessageSquare class="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                <span class="break-words">{{ item.pendingNote }}</span>
              </p>
            </div>
            <span
              class="shrink-0 rounded-full bg-warning/15 px-2.5 py-1 text-xs font-bold text-warning tabular-nums"
            >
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
              <Check class="mr-1 h-3.5 w-3.5" />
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
              <MessageSquare class="mr-1 h-3.5 w-3.5" />
              Note
            </AppButton>
            <AppButton
              variant="secondary"
              size="sm"
              :disabled="busy || offline"
              @click="emit('openReject', item)"
            >
              <RotateCcw class="mr-1 h-3.5 w-3.5" />
              Send back
            </AppButton>
          </div>
          <p v-else class="text-xs text-warning">Waiting for {{ profile.assignerRoleLabel }}</p>
        </li>
      </ul>
    </AppCard>

    <AppCard class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <CheckSquare class="h-4 w-4 text-accent" />
          <h2 class="text-sm font-semibold text-ink">Tasks</h2>
          <span
            class="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-ink-subtle tabular-nums"
          >
            {{ openItems.length }}
          </span>
        </div>
        <div v-if="isAssigner" class="flex flex-wrap items-center gap-1.5">
          <AppButton
            variant="secondary"
            size="sm"
            data-testid="new-makeup-button"
            :disabled="busy || offline"
            @click="emit('openCreateMakeup')"
          >
            <ListChecks class="mr-1 h-3.5 w-3.5" />
            Make-up
          </AppButton>
          <AppButton
            variant="primary"
            size="sm"
            :disabled="busy || offline"
            @click="emit('openCreate')"
          >
            <Plus class="mr-1 h-3.5 w-3.5" />
            New task
          </AppButton>
        </div>
      </div>

      <div v-if="loading && openItems.length === 0" class="space-y-3" aria-busy="true">
        <div v-for="n in 3" :key="n" class="h-24 animate-pulse rounded-2xl bg-surface-muted" />
      </div>

      <p v-else-if="openItems.length === 0" class="py-5 text-center text-xs text-ink-subtle">
        <template v-if="items.length === 0">
          <template v-if="isAssigner">
            No tasks yet. Select <strong>New task</strong> to add one.
          </template>
          <template v-else> No open tasks right now. </template>
        </template>
        <template v-else>All open tasks are done.</template>
      </p>

      <ul v-else class="space-y-3">
        <li
          v-for="item in openItems"
          :key="item.quest.id"
          data-testid="quest-item"
          class="space-y-3 rounded-2xl border border-border bg-surface p-3.5"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <p class="text-sm font-semibold break-words text-ink">{{ item.payload.title }}</p>
              <p
                v-if="item.payload.description.length > 0"
                class="text-xs leading-relaxed break-words text-ink-muted"
              >
                {{ item.payload.description }}
              </p>
            </div>
            <span
              class="shrink-0 rounded-full bg-positive/15 px-2.5 py-1 text-xs font-bold text-positive tabular-nums"
            >
              +{{ item.quest.points }} {{ profile.currencyEmoji }}
            </span>
          </div>

          <p
            v-if="item.lastRejectionNote !== null"
            data-testid="quest-rejection-note"
            class="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {{ profile.assignerRoleLabel }} feedback: {{ item.lastRejectionNote }}
          </p>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                class="inline-flex items-center gap-1 rounded-full border border-border bg-surface-card px-2 py-0.5 text-xs text-ink-muted"
              >
                <Repeat class="h-3 w-3 text-accent" />
                {{ formatRecurrenceSummary(item.quest.recurrence) }}
              </span>
              <span
                v-if="item.quest.requiresApproval"
                class="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning"
              >
                <ShieldCheck class="h-3 w-3" />
                Approval
              </span>
              <span
                v-if="item.quest.streakCount > 0"
                data-testid="quest-streak-pill"
                :class="[
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
                  isPaused ? 'bg-warning-soft text-warning' : 'bg-accent-soft text-accent',
                ]"
              >
                <Flame class="h-3 w-3" />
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
                  <Pencil class="h-3.5 w-3.5" />
                </AppButton>
                <AppButton
                  variant="ghost"
                  size="sm"
                  :aria-label="`Archive ${item.payload.title}`"
                  :disabled="busy || offline"
                  @click="confirmingArchiveId = item.quest.id"
                >
                  <Archive class="h-3.5 w-3.5 text-danger" />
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
      </ul>
    </AppCard>

    <AppCard v-if="completedItems.length > 0" class="space-y-3">
      <div class="flex items-center gap-2">
        <CheckCircle2 class="h-4 w-4 text-positive" />
        <h2 class="text-sm font-semibold text-ink">Completed this cycle</h2>
        <span
          class="rounded-full bg-positive/15 px-2 py-0.5 text-xs font-semibold text-positive tabular-nums"
        >
          {{ completedItems.length }}
        </span>
      </div>

      <ul class="space-y-2">
        <li
          v-for="item in completedItems"
          :key="item.quest.id"
          data-testid="quest-completed-item"
          class="space-y-2 rounded-2xl border border-border bg-surface/70 px-3.5 py-2.5"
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
            <div class="flex shrink-0 items-center gap-2">
              <span
                v-if="item.quest.streakCount > 0"
                data-testid="quest-streak-pill"
                :class="[
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
                  isPaused ? 'bg-warning-soft text-warning' : 'bg-accent-soft text-accent',
                ]"
              >
                <Flame class="h-3 w-3" />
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
              class="flex items-start gap-1.5 rounded-xl border border-positive/30 bg-positive/10 px-3 py-2 text-xs text-positive"
            >
              <Heart class="mt-0.5 h-3.5 w-3.5 shrink-0" />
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
      </ul>
    </AppCard>
  </div>
</template>
