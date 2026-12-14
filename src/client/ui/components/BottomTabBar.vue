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
  return active ? "text-ink font-semibold" : "text-ink-subtle hover:text-ink";
}
</script>

<template>
  <nav
    aria-label="Primary navigation"
    class="pointer-events-auto fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface-card/95 safe-bottom backdrop-blur-sm md:static md:z-auto md:border-t-0 md:border-b md:bg-transparent md:pb-0 md:backdrop-blur-none"
  >
    <div
      class="mx-auto grid max-w-md grid-cols-4 md:mx-0 md:flex md:max-w-none md:items-center md:gap-7"
    >
      <button
        type="button"
        :aria-current="activeTab === 'tasks' ? 'page' : undefined"
        :class="[
          'relative flex min-h-12 flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium transition md:min-h-10 md:flex-row md:gap-2 md:py-2.5 md:text-sm',
          tabClass(activeTab === 'tasks'),
        ]"
        @click="emit('select', 'tasks')"
      >
        <span
          v-if="activeTab === 'tasks'"
          aria-hidden="true"
          class="sj-tab-indicator absolute inset-x-4 top-0 h-[2px] bg-accent md:inset-x-0 md:top-auto md:bottom-0"
        />
        <CheckSquare class="h-4 w-4 shrink-0" />
        <span>Tasks</span>
      </button>

      <button
        type="button"
        :aria-current="activeTab === 'rules' ? 'page' : undefined"
        :class="[
          'relative flex min-h-12 flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium transition md:min-h-10 md:flex-row md:gap-2 md:py-2.5 md:text-sm',
          tabClass(activeTab === 'rules'),
        ]"
        @click="emit('select', 'rules')"
      >
        <span
          v-if="activeTab === 'rules'"
          aria-hidden="true"
          class="sj-tab-indicator absolute inset-x-4 top-0 h-[2px] bg-accent md:inset-x-0 md:top-auto md:bottom-0"
        />
        <ScrollText class="h-4 w-4 shrink-0" />
        <span>Rules</span>
      </button>

      <button
        type="button"
        :aria-current="activeTab === 'rewards' ? 'page' : undefined"
        :class="[
          'relative flex min-h-12 flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium transition md:min-h-10 md:flex-row md:gap-2 md:py-2.5 md:text-sm',
          tabClass(activeTab === 'rewards'),
        ]"
        @click="emit('select', 'rewards')"
      >
        <span
          v-if="activeTab === 'rewards'"
          aria-hidden="true"
          class="sj-tab-indicator absolute inset-x-4 top-0 h-[2px] bg-accent md:inset-x-0 md:top-auto md:bottom-0"
        />
        <Gift class="h-4 w-4 shrink-0" />
        <span>Rewards</span>
      </button>

      <button
        type="button"
        :aria-current="activeTab === 'history' ? 'page' : undefined"
        :class="[
          'relative flex min-h-12 flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium transition md:min-h-10 md:flex-row md:gap-2 md:py-2.5 md:text-sm',
          tabClass(activeTab === 'history'),
        ]"
        @click="emit('select', 'history')"
      >
        <span
          v-if="activeTab === 'history'"
          aria-hidden="true"
          class="sj-tab-indicator absolute inset-x-4 top-0 h-[2px] bg-accent md:inset-x-0 md:top-auto md:bottom-0"
        />
        <History class="h-4 w-4 shrink-0" />
        <span>History</span>
      </button>
    </div>
  </nav>
</template>
