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
  return active ? "text-accent" : "text-ink-subtle hover:text-ink-muted";
}
</script>

<template>
  <nav
    aria-label="Primary navigation"
    class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface-card/95 safe-bottom backdrop-blur-md"
  >
    <div class="mx-auto grid max-w-md grid-cols-4 px-3 pt-2">
      <button
        type="button"
        :class="[
          'flex flex-col items-center gap-1 py-1 text-xs font-medium transition',
          tabClass(activeTab === 'tasks'),
        ]"
        @click="emit('select', 'tasks')"
      >
        <CheckSquare class="h-5 w-5" />
        <span>Tasks</span>
      </button>
      <button
        type="button"
        :class="[
          'flex flex-col items-center gap-1 py-1 text-xs font-medium transition',
          tabClass(activeTab === 'rules'),
        ]"
        @click="emit('select', 'rules')"
      >
        <ScrollText class="h-5 w-5" />
        <span>Rules</span>
      </button>
      <button
        type="button"
        :class="[
          'flex flex-col items-center gap-1 py-1 text-xs font-medium transition',
          tabClass(activeTab === 'rewards'),
        ]"
        @click="emit('select', 'rewards')"
      >
        <Gift class="h-5 w-5" />
        <span>Rewards</span>
      </button>
      <button
        type="button"
        :class="[
          'flex flex-col items-center gap-1 py-1 text-xs font-medium transition',
          tabClass(activeTab === 'history'),
        ]"
        @click="emit('select', 'history')"
      >
        <History class="h-5 w-5" />
        <span>History</span>
      </button>
    </div>
  </nav>
</template>
