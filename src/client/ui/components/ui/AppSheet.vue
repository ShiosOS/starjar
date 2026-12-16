<script setup lang="ts">
import { X } from "@lucide/vue";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "reka-ui";

defineProps<{
  open: boolean;
  title: string;
  description?: string;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
}>();
</script>

<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay data-starjar-overlay class="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs" />
      <DialogContent
        data-starjar-sheet
        v-bind="description === undefined ? { 'aria-describedby': undefined } : {}"
        class="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] border-t border-border bg-surface shadow-2xl outline-none md:inset-auto md:top-1/2 md:bottom-auto md:left-1/2 md:max-h-[85dvh] md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[26px] md:border"
      >
        <div class="shrink-0 border-b border-border/70 px-6 pt-3 pb-3.5 md:px-7 md:pt-5">
          <div class="mx-auto mb-3 h-[5px] w-10 rounded-full bg-border md:hidden" />
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <DialogTitle class="text-xl font-bold tracking-tight text-ink">
                {{ title }}
              </DialogTitle>
              <DialogDescription
                v-if="description !== undefined"
                class="mt-0.5 text-sm text-ink-muted"
              >
                {{ description }}
              </DialogDescription>
            </div>
            <DialogClose
              aria-label="Close sheet"
              class="flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center rounded-full border border-border bg-surface-card text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              <X class="h-4 w-4" aria-hidden="true" />
            </DialogClose>
          </div>
        </div>

        <div
          class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-4 safe-bottom md:px-7 md:pb-7"
        >
          <slot />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
