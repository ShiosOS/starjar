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
      <DialogOverlay class="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs" />
      <DialogContent
        class="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-t border-border bg-surface-card px-5 pt-4 safe-bottom shadow-2xl outline-none"
      >
        <div class="mx-auto mb-3 h-1 w-10 rounded-full bg-border" />
        <div class="flex items-start justify-between gap-3">
          <div>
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
            class="rounded-xl p-1.5 text-ink-subtle transition hover:text-ink"
          >
            <X class="h-4 w-4" />
          </DialogClose>
        </div>

        <div class="mt-4">
          <slot />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
