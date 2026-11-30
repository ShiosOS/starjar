<script setup lang="ts">
import { CheckSquare, History, ShoppingBag, SlidersHorizontal } from "@lucide/vue";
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
          tabClass(activeTab === 'quests'),
        ]"
        @click="emit('select', 'quests')"
      >
        <CheckSquare class="h-5 w-5" />
        <span>Quests</span>
      </button>
      <button
        type="button"
        :class="[
          'flex flex-col items-center gap-1 py-1 text-xs font-medium transition',
          tabClass(activeTab === 'shop'),
        ]"
        @click="emit('select', 'shop')"
      >
        <ShoppingBag class="h-5 w-5" />
        <span>Shop</span>
      </button>
      <button
        type="button"
        :class="[
          'flex flex-col items-center gap-1 py-1 text-xs font-medium transition',
          tabClass(activeTab === 'activity'),
        ]"
        @click="emit('select', 'activity')"
      >
        <History class="h-5 w-5" />
        <span>Activity</span>
      </button>
      <button
        type="button"
        :class="[
          'flex flex-col items-center gap-1 py-1 text-xs font-medium transition',
          tabClass(activeTab === 'settings'),
        ]"
        @click="emit('select', 'settings')"
      >
        <SlidersHorizontal class="h-5 w-5" />
        <span>Settings</span>
      </button>
    </div>
  </nav>
</template>
