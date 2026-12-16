<script setup lang="ts">
import type { AppTab } from "./navigation";

const props = withDefaults(
  defineProps<{
    activeTab: AppTab;
    pendingTasksCount?: number;
    pendingRewardsCount?: number;
  }>(),
  {
    pendingTasksCount: 0,
    pendingRewardsCount: 0,
  },
);

const emit = defineEmits<{
  select: [tab: AppTab];
}>();

function isTabActive(tab: "tasks" | "rewards" | "history"): boolean {
  return props.activeTab === tab;
}

function tabClass(active: boolean): string {
  return active ? "text-ink font-semibold" : "text-ink-subtle hover:text-ink";
}
</script>

<template>
  <nav
    aria-label="Primary navigation"
    class="pointer-events-auto fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 safe-bottom backdrop-blur-md lg:static lg:z-auto lg:border-t-0 lg:border-b lg:bg-transparent lg:px-10 lg:pt-6 lg:pb-0 lg:backdrop-blur-none"
  >
    <div
      class="mx-auto grid max-w-md grid-cols-3 lg:mx-0 lg:flex lg:max-w-none lg:items-center lg:gap-8"
    >
      <button
        type="button"
        :aria-current="isTabActive('tasks') ? 'page' : undefined"
        :class="[
          'relative flex min-h-14 flex-col items-center justify-center gap-1 pt-2 pb-1.5 text-[11.5px] font-semibold transition lg:min-h-11 lg:flex-row lg:gap-2 lg:py-3 lg:text-[15px]',
          tabClass(isTabActive('tasks')),
        ]"
        @click="emit('select', 'tasks')"
      >
        <span class="relative">
          <svg class="h-[22px] w-[22px]" viewBox="0 0 24 24" aria-hidden="true">
            <template v-if="isTabActive('tasks')">
              <circle cx="12" cy="12" r="9.5" fill="currentColor" />
              <path
                d="M8.3 12.3l2.5 2.5 5-5.3"
                fill="none"
                stroke="var(--surface)"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </template>
            <template v-else>
              <circle
                cx="12"
                cy="12"
                r="8.5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.9"
              />
              <path
                d="M8.5 12.3l2.4 2.4 4.8-5.1"
                fill="none"
                stroke="currentColor"
                stroke-width="1.9"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </template>
          </svg>
          <span
            v-if="pendingTasksCount > 0"
            aria-hidden="true"
            class="absolute -top-0.5 -right-1 h-2 w-2 rounded-full bg-accent"
          />
        </span>
        <span>Today</span>
        <span
          v-if="isTabActive('tasks')"
          aria-hidden="true"
          class="sj-tab-indicator hidden lg:absolute lg:inset-x-0 lg:bottom-0 lg:block lg:h-[2.5px] lg:rounded-full lg:bg-ink"
        />
      </button>

      <button
        type="button"
        :aria-current="isTabActive('rewards') ? 'page' : undefined"
        :class="[
          'relative flex min-h-14 flex-col items-center justify-center gap-1 pt-2 pb-1.5 text-[11.5px] font-semibold transition lg:min-h-11 lg:flex-row lg:gap-2 lg:py-3 lg:text-[15px]',
          tabClass(isTabActive('rewards')),
        ]"
        @click="emit('select', 'rewards')"
      >
        <span class="relative">
          <svg class="h-[22px] w-[22px]" viewBox="0 0 24 24" aria-hidden="true">
            <template v-if="isTabActive('rewards')">
              <rect x="4" y="10" width="16" height="10" rx="2.4" fill="currentColor" />
              <path d="M12 10v10M4 13.5h16" stroke="var(--surface)" stroke-width="1.9" />
              <path
                d="M12 10c-1.8-3.2-5-3.4-5-1.1C7 10 9.5 10 12 10zm0 0c1.8-3.2 5-3.4 5-1.1 0 1.1-2.5 1.1-5 1.1z"
                fill="currentColor"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linejoin="round"
              />
            </template>
            <template v-else>
              <rect
                x="4"
                y="10"
                width="16"
                height="10"
                rx="2.2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.9"
              />
              <path
                d="M12 10v10M4 13.5h16M12 10c-1.8-3.2-5-3.4-5-1.1C7 10 9.5 10 12 10zm0 0c1.8-3.2 5-3.4 5-1.1 0 1.1-2.5 1.1-5 1.1z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.9"
                stroke-linejoin="round"
              />
            </template>
          </svg>
          <span
            v-if="pendingRewardsCount > 0"
            aria-hidden="true"
            class="absolute -top-0.5 -right-1 h-2 w-2 rounded-full bg-accent"
          />
        </span>
        <span>Rewards</span>
        <span
          v-if="isTabActive('rewards')"
          aria-hidden="true"
          class="sj-tab-indicator hidden lg:absolute lg:inset-x-0 lg:bottom-0 lg:block lg:h-[2.5px] lg:rounded-full lg:bg-ink"
        />
      </button>

      <button
        type="button"
        :aria-current="isTabActive('history') ? 'page' : undefined"
        :class="[
          'relative flex min-h-14 flex-col items-center justify-center gap-1 pt-2 pb-1.5 text-[11.5px] font-semibold transition lg:min-h-11 lg:flex-row lg:gap-2 lg:py-3 lg:text-[15px]',
          tabClass(isTabActive('history')),
        ]"
        @click="emit('select', 'history')"
      >
        <svg class="h-[22px] w-[22px]" viewBox="0 0 24 24" aria-hidden="true">
          <template v-if="isTabActive('history')">
            <path
              d="M6 4h12v16l-2-1.6-2 1.6-2-1.6-2 1.6-2-1.6-2 1.6z"
              fill="currentColor"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linejoin="round"
            />
            <path
              d="M9 9h6M9 13h4"
              stroke="var(--surface)"
              stroke-width="2"
              stroke-linecap="round"
            />
          </template>
          <template v-else>
            <path
              d="M6 4h12v16l-2-1.6-2 1.6-2-1.6-2 1.6-2-1.6-2 1.6z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.9"
              stroke-linejoin="round"
            />
            <path
              d="M9 9h6M9 13h4"
              stroke="currentColor"
              stroke-width="1.9"
              stroke-linecap="round"
            />
          </template>
        </svg>
        <span>History</span>
        <span
          v-if="isTabActive('history')"
          aria-hidden="true"
          class="sj-tab-indicator hidden lg:absolute lg:inset-x-0 lg:bottom-0 lg:block lg:h-[2.5px] lg:rounded-full lg:bg-ink"
        />
      </button>
    </div>
  </nav>
</template>
