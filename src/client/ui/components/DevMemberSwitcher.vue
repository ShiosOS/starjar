<script setup lang="ts">
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  activeSlot: MemberSlot;
  busy: boolean;
}>();

const emit = defineEmits<{
  select: [slot: MemberSlot];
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
  <AppCard tone="warning" compact aria-label="Local development member switcher">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-xs font-medium tracking-wide text-warning uppercase"> Local Dev Mode </span>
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
          Member A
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
          Member B
        </button>
      </div>
    </div>
  </AppCard>
</template>
