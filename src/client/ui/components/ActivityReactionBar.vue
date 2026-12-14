<script setup lang="ts">
import {
  ACTIVITY_REACTIONS,
  type ActivityEntry,
  type ActivityReaction,
} from "../../../shared/domain/activity/activity-entry";
import {
  memberDisplayName,
  type HouseholdProfile,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";

const props = defineProps<{
  entry: ActivityEntry | null;
  currentSlot: MemberSlot;
  currentMemberId?: string | undefined;
  profile: HouseholdProfile;
  disabled: boolean;
}>();

const emit = defineEmits<{
  react: [payload: { entryId: string; reaction: ActivityReaction }];
}>();

function reactorsFor(entry: ActivityEntry, emoji: ActivityReaction): readonly MemberSlot[] {
  return entry.reactions
    .filter((record) => record.reaction === emoji)
    .map((record) => record.memberSlot);
}

function hasMyReaction(entry: ActivityEntry, emoji: ActivityReaction): boolean {
  const myId = props.currentMemberId ?? props.currentSlot;
  return entry.reactions.some(
    (record) => (record.memberId ?? record.memberSlot) === myId && record.reaction === emoji,
  );
}

function reactorSummary(entry: ActivityEntry, emoji: ActivityReaction): string {
  const slots = reactorsFor(entry, emoji);
  if (slots.length === 0) {
    return "";
  }
  if (slots.length === 1 && slots[0] !== undefined) {
    return memberDisplayName(props.profile, slots[0]);
  }
  return String(slots.length);
}

function reactionAriaLabel(entry: ActivityEntry, emoji: ActivityReaction): string {
  const slots = reactorsFor(entry, emoji);
  const active = hasMyReaction(entry, emoji);
  if (slots.length === 0) {
    return `React with ${emoji}`;
  }
  const names = slots.map((slot) => memberDisplayName(props.profile, slot)).join(", ");
  return active
    ? `Remove ${emoji} reaction (${names})`
    : `React with ${emoji} (reacted by ${names})`;
}
</script>

<template>
  <div v-if="entry !== null" class="flex flex-wrap items-center gap-1.5">
    <button
      v-for="emoji in ACTIVITY_REACTIONS"
      :key="emoji"
      type="button"
      data-testid="activity-reaction-button"
      :aria-pressed="hasMyReaction(entry, emoji)"
      :aria-label="reactionAriaLabel(entry, emoji)"
      :title="reactionAriaLabel(entry, emoji)"
      :disabled="disabled"
      :class="[
        'sj-reaction-btn inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition active:scale-95 disabled:opacity-50',
        hasMyReaction(entry, emoji)
          ? 'border-accent bg-accent-soft font-medium text-accent'
          : reactorsFor(entry, emoji).length > 0
            ? 'border-border bg-surface-muted text-ink'
            : 'border-border/70 bg-surface text-ink-subtle hover:border-border hover:text-ink',
      ]"
      @click="emit('react', { entryId: entry.id, reaction: emoji })"
    >
      <span>{{ emoji }}</span>
      <span v-if="reactorsFor(entry, emoji).length > 0" class="text-[11px] leading-none">
        {{ reactorSummary(entry, emoji) }}
      </span>
    </button>
  </div>
</template>
