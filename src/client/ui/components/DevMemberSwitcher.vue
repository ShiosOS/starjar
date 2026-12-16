<script setup lang="ts">
import { RotateCcw } from "@lucide/vue";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";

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
  return slot === props.activeSlot
    ? "bg-surface text-ink shadow-xs"
    : "text-on-stage-muted hover:text-on-stage";
}
</script>

<template>
  <section
    :aria-label="
      props.demoMode === true
        ? 'Interactive demo member switcher'
        : 'Local development member switcher'
    "
    class="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-stage-pill px-3 py-2 text-on-stage"
  >
    <span class="text-[11px] font-semibold tracking-wide text-on-stage-muted uppercase">
      {{ props.demoMode === true ? "Demo" : "Dev" }}
    </span>
    <div class="flex flex-wrap items-center gap-1.5">
      <div class="inline-flex rounded-[11px] bg-black/15 p-0.5">
        <button
          type="button"
          :disabled="busy"
          :class="[
            'rounded-[9px] px-2.5 py-1 text-xs font-semibold transition',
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
            'rounded-[9px] px-2.5 py-1 text-xs font-semibold transition',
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
        class="inline-flex items-center gap-1 rounded-[10px] bg-stage-pill px-2.5 py-1 text-xs font-semibold text-on-stage transition hover:bg-stage-pill-hover disabled:opacity-50"
        @click="emit('reset')"
      >
        <RotateCcw class="h-3 w-3" aria-hidden="true" />
        Reset
      </button>
    </div>
  </section>
</template>
