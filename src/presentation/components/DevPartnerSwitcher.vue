<script setup lang="ts">
import type { PartnerSlot } from "../../domain/household/partner-slot";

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
</script>

<template>
  <aside
    aria-label="Local development partner switcher"
    class="rounded-2xl border border-amber-500/30 bg-amber-950/30 p-3"
  >
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs font-medium tracking-wide text-amber-300 uppercase">
        Local Dev Mode
      </span>
      <div class="inline-flex rounded-xl bg-slate-950/70 p-1">
        <button
          type="button"
          :disabled="busy"
          :class="[
            'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
            activeSlot === 'partner_a'
              ? 'bg-amber-400 text-slate-950'
              : 'text-slate-300 hover:text-white',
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
            activeSlot === 'partner_b'
              ? 'bg-amber-400 text-slate-950'
              : 'text-slate-300 hover:text-white',
          ]"
          @click="choose('partner_b')"
        >
          Partner B
        </button>
      </div>
    </div>
  </aside>
</template>
