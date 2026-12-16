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
    return `${props.pendingQueueCount} ${unit} queued · Syncs when back online`;
  }
  if (props.cachedAt !== null) {
    const time = new Date(props.cachedAt).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    return `Saved ${time} · Changes sync when back online`;
  }
  return "Offline mode · Changes sync when back online";
});
</script>

<template>
  <div
    role="status"
    data-testid="offline-banner"
    class="flex items-center gap-2 rounded-[14px] bg-stage-pill px-3.5 py-2 text-xs text-on-stage"
  >
    <WifiOff class="h-3.5 w-3.5 shrink-0 opacity-90" aria-hidden="true" />
    <p class="min-w-0 truncate font-medium">{{ statusLabel }}</p>
  </div>
</template>
