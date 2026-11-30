<script setup lang="ts">
import { WifiOff } from "@lucide/vue";
import { computed } from "vue";

const props = defineProps<{
  cachedAt: number | null;
}>();

const cachedLabel = computed(() => {
  if (props.cachedAt === null) {
    return "Showing local encrypted cache";
  }
  const time = new Date(props.cachedAt).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  return `Cached at ${time} · Read-only until back online`;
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
      <p class="text-[11px] text-ink-muted">{{ cachedLabel }}</p>
    </div>
  </div>
</template>
