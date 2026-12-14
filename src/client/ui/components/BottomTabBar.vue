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
    class="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 safe-bottom md:pointer-events-auto md:static md:z-auto md:px-0 md:pb-0"
  >
    <div
      class="pointer-events-auto mx-auto grid max-w-md grid-cols-4 gap-1 rounded-3xl border border-border bg-surface-card/95 p-1.5 shadow-lg backdrop-blur-md md:mx-0 md:max-w-none md:gap-1.5 md:rounded-2xl md:p-1.5 md:shadow-sm"
    >
      <button
        type="button"
        :aria-current="activeTab === 'tasks' ? 'page' : undefined"
        :class="[
          'flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl border py-1.5 text-xs font-medium transition md:min-h-10 md:flex-row md:gap-2 md:rounded-xl md:px-4 md:text-sm',
          tabClass(activeTab === 'tasks'),
        ]"
        @click="emit('select', 'tasks')"
      >
        <CheckSquare class="h-4.5 w-4.5 md:h-4 md:w-4" />
        <span>Tasks</span>
      </button>
      <button
        type="button"
        :aria-current="activeTab === 'rules' ? 'page' : undefined"
        :class="[
          'flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl border py-1.5 text-xs font-medium transition md:min-h-10 md:flex-row md:gap-2 md:rounded-xl md:px-4 md:text-sm',
          tabClass(activeTab === 'rules'),
        ]"
        @click="emit('select', 'rules')"
      >
        <ScrollText class="h-4.5 w-4.5 md:h-4 md:w-4" />
        <span>Rules</span>
      </button>
      <button
        type="button"
        :aria-current="activeTab === 'rewards' ? 'page' : undefined"
        :class="[
          'flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl border py-1.5 text-xs font-medium transition md:min-h-10 md:flex-row md:gap-2 md:rounded-xl md:px-4 md:text-sm',
          tabClass(activeTab === 'rewards'),
        ]"
        @click="emit('select', 'rewards')"
      >
        <Gift class="h-4.5 w-4.5 md:h-4 md:w-4" />
        <span>Rewards</span>
      </button>
      <button
        type="button"
        :aria-current="activeTab === 'history' ? 'page' : undefined"
        :class="[
          'flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl border py-1.5 text-xs font-medium transition md:min-h-10 md:flex-row md:gap-2 md:rounded-xl md:px-4 md:text-sm',
          tabClass(activeTab === 'history'),
        ]"
        @click="emit('select', 'history')"
      >
        <History class="h-4.5 w-4.5 md:h-4 md:w-4" />
        <span>History</span>
      </button>
    </div>
  </nav>
</template>
