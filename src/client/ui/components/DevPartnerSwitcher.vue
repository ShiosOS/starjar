<script setup lang="ts">
import type { PartnerSlot } from "../../../shared/domain/household/partner-slot";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  activeSlot: PartnerSlot;
  busy: boolean;
}>();

const emit = defineEmits<{
  select: [slot: PartnerSlot];
}>();

function choose(slot: PartnerSlot): void {
  if (props.busy || slot === props.activeSlot) {
    return;
  }
  emit("select", slot);
}

function segmentClass(slot: PartnerSlot): string {
  return slot === props.activeSlot ? "bg-warning text-surface" : "text-ink-muted hover:text-ink";
}
</script>

<template>
  <AppCard tone="warning" compact aria-label="Local development partner switcher">
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs font-medium tracking-wide text-warning uppercase"> Local Dev Mode </span>
      <div class="inline-flex rounded-xl bg-surface p-1">
        <button
          type="button"
          :disabled="busy"
          :class="[
            'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
            segmentClass('partner_a'),
          ]"
          @click="choose('partner_a')"
        >
          Partner A
        </button>
        <button
          type="button"
          :disabled="busy"
          :class="[
            'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
            segmentClass('partner_b'),
          ]"
          @click="choose('partner_b')"
        >
          Partner B
        </button>
      </div>
    </div>
  </AppCard>
</template>
