<script setup lang="ts">
import { CheckSquare, Gift, History, ScrollText } from "@lucide/vue";
import type { AppTab } from "./navigation";

defineProps<{
  activeTab: AppTab;
}>();

const emit = defineEmits<{
  select: [tab: AppTab];
}>();

function tabClass(active: boolean): string {
  return active
    ? "border-accent/65 bg-accent-soft text-accent font-semibold"
    : "border-transparent text-ink-subtle hover:text-ink-muted";
}
</script>

<template>
  <nav
    aria-label="Primary navigation"
    class="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 safe-bottom"
  >
    <div
      class="pointer-events-auto mx-auto grid max-w-md grid-cols-4 gap-1 rounded-3xl border border-border bg-surface-card/95 p-1.5 shadow-lg backdrop-blur-md"
    >
      <button
        type="button"
        :aria-current="activeTab === 'tasks' ? 'page' : undefined"
        :class="[
          'flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl border py-1.5 text-xs font-medium transition',
          tabClass(activeTab === 'tasks'),
        ]"
        @click="emit('select', 'tasks')"
      >
        <CheckSquare class="h-4.5 w-4.5" />
        <span>Tasks</span>
      </button>
      <button
        type="button"
        :aria-current="activeTab === 'rules' ? 'page' : undefined"
        :class="[
          'flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl border py-1.5 text-xs font-medium transition',
          tabClass(activeTab === 'rules'),
        ]"
        @click="emit('select', 'rules')"
      >
        <ScrollText class="h-4.5 w-4.5" />
        <span>Rules</span>
      </button>
      <button
        type="button"
        :aria-current="activeTab === 'rewards' ? 'page' : undefined"
        :class="[
          'flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl border py-1.5 text-xs font-medium transition',
          tabClass(activeTab === 'rewards'),
        ]"
        @click="emit('select', 'rewards')"
      >
        <Gift class="h-4.5 w-4.5" />
        <span>Rewards</span>
      </button>
      <button
        type="button"
        :aria-current="activeTab === 'history' ? 'page' : undefined"
        :class="[
          'flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl border py-1.5 text-xs font-medium transition',
          tabClass(activeTab === 'history'),
        ]"
        @click="emit('select', 'history')"
      >
        <History class="h-4.5 w-4.5" />
        <span>History</span>
      </button>
    </div>
  </nav>
</template>
