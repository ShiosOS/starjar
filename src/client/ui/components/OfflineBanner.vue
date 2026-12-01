<script setup lang="ts">
import { WifiOff } from "@lucide/vue";
import { computed } from "vue";

const props = defineProps<{
  cachedAt: number | null;
  pendingQueueCount: number;
}>();

const statusLabel = computed(() => {
  if (props.pendingQueueCount > 0) {
    const unit = props.pendingQueueCount === 1 ? "change" : "changes";
    return `${props.pendingQueueCount} ${unit} queued · Syncs automatically when back online`;
  }
  if (props.cachedAt !== null) {
    const time = new Date(props.cachedAt).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    return `Saved at ${time} · Changes made offline will sync when back online`;
  }
  return "Changes made offline will sync when back online";
});
</script>

<template>
  <div
    role="status"
    data-testid="offline-banner"
    class="flex items-center gap-2.5 rounded-2xl border border-warning-border bg-warning-soft px-3.5 py-2.5 text-xs text-ink"
  >
    <WifiOff class="h-4 w-4 shrink-0 text-warning" />
    <div class="min-w-0">
      <p class="font-semibold">Offline Mode</p>
      <p class="text-[11px] text-ink-muted">{{ statusLabel }}</p>
    </div>
  </div>
</template>
