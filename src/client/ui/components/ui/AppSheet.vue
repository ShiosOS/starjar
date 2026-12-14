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
      <DialogOverlay data-starjar-overlay class="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs" />
      <DialogContent
        data-starjar-sheet
        v-bind="description === undefined ? { 'aria-describedby': undefined } : {}"
        class="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border-t border-border bg-surface-card shadow-2xl outline-none md:inset-auto md:top-1/2 md:bottom-auto md:left-1/2 md:max-h-[85dvh] md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-3xl md:border"
      >
        <div class="shrink-0 px-5 pt-4 pb-3 md:px-6 md:pt-5">
          <div class="mx-auto mb-3 h-1 w-10 rounded-full bg-border md:hidden" />
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <DialogTitle class="text-base font-semibold text-ink">{{ title }}</DialogTitle>
              <DialogDescription
                v-if="description !== undefined"
                class="mt-0.5 text-xs text-ink-subtle"
              >
                {{ description }}
              </DialogDescription>
            </div>
            <DialogClose
              aria-label="Close sheet"
              class="flex h-9 w-9 shrink-0 touch-manipulation items-center justify-center rounded-xl text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              <X class="h-4.5 w-4.5" aria-hidden="true" />
            </DialogClose>
          </div>
        </div>

        <div
          class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 safe-bottom md:px-6 md:pb-6"
        >
          <slot />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
