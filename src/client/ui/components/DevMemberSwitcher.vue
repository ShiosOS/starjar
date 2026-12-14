<script setup lang="ts">
import { RotateCcw } from "@lucide/vue";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  activeSlot: MemberSlot;
  busy: boolean;
  demoMode?: boolean;
}>();

const emit = defineEmits<{
  select: [slot: MemberSlot];
  reset: [];
}>();

function choose(slot: MemberSlot): void {
  if (props.busy || slot === props.activeSlot) {
    return;
  }
  emit("select", slot);
}

function segmentClass(slot: MemberSlot): string {
  return slot === props.activeSlot ? "bg-warning text-surface" : "text-ink-muted hover:text-ink";
}
</script>

<template>
  <AppCard
    tone="warning"
    compact
    :aria-label="
      props.demoMode === true
        ? 'Interactive demo member switcher'
        : 'Local development member switcher'
    "
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-xs font-medium tracking-wide text-warning uppercase">
        {{ props.demoMode === true ? "Interactive Demo" : "Local Dev Mode" }}
      </span>
      <div class="flex flex-wrap items-center gap-2">
        <div class="inline-flex rounded-xl bg-surface p-1">
          <button
            type="button"
            :disabled="busy"
            :class="[
              'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
              segmentClass('member_a'),
            ]"
            @click="choose('member_a')"
          >
            {{ props.demoMode === true ? "Alex (Organizer)" : "Member A" }}
          </button>
          <button
            type="button"
            :disabled="busy"
            :class="[
              'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
              segmentClass('member_b'),
            ]"
            @click="choose('member_b')"
          >
            {{ props.demoMode === true ? "Sam (Earner)" : "Member B" }}
          </button>
        </div>
        <button
          v-if="props.demoMode === true"
          type="button"
          data-testid="demo-reset-button"
          :disabled="busy"
          class="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted transition hover:text-ink disabled:opacity-50"
          @click="emit('reset')"
        >
          <RotateCcw class="h-3.5 w-3.5" aria-hidden="true" />
          Reset
        </button>
      </div>
    </div>
  </AppCard>
</template>
