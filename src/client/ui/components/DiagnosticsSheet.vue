<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { computed } from "vue";
import AppButton from "./ui/AppButton.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  appVersion: string;
  liveConnected: boolean;
  isOffline: boolean;
  pendingQueueCount: number;
  conflictCount: number;
  cachedAt: number | null;
  busy: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  clearCacheAndReload: [];
}>();

const liveSyncLabel = computed(() => {
  if (props.isOffline) {
    return "Offline";
  }
  return props.liveConnected ? "Connected" : "Reconnecting";
});

const liveSyncToneClass = computed(() => {
  if (props.isOffline) {
    return "text-warning";
  }
  return props.liveConnected ? "text-positive" : "text-ink-muted";
});

const lastCachedLabel = computed(() => {
  if (props.cachedAt === null) {
    return "Not saved yet";
  }
  return new Date(props.cachedAt).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
});
</script>

<template>
  <AppSheet
    :open="open"
    title="Troubleshooting"
    description="Connection status and offline sync health for this device."
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-4">
      <dl class="divide-y divide-border rounded-2xl border border-border bg-surface px-3.5 text-xs">
        <div class="flex items-center justify-between py-2.5">
          <dt class="text-ink-subtle">App Version</dt>
          <dd data-testid="diagnostics-app-version" class="font-semibold text-ink tabular-nums">
            v{{ appVersion }}
          </dd>
        </div>
        <div class="flex items-center justify-between py-2.5">
          <dt class="text-ink-subtle">Live Sync</dt>
          <dd data-testid="diagnostics-live-sync" :class="['font-semibold', liveSyncToneClass]">
            {{ liveSyncLabel }}
          </dd>
        </div>
        <div class="flex items-center justify-between py-2.5">
          <dt class="text-ink-subtle">Pending Offline Queue</dt>
          <dd data-testid="diagnostics-queue-count" class="font-semibold text-ink tabular-nums">
            {{ pendingQueueCount }}
          </dd>
        </div>
        <div class="flex items-center justify-between py-2.5">
          <dt class="text-ink-subtle">Sync Conflicts</dt>
          <dd
            data-testid="diagnostics-conflict-count"
            :class="['font-semibold tabular-nums', conflictCount > 0 ? 'text-danger' : 'text-ink']"
          >
            {{ conflictCount }}
          </dd>
        </div>
        <div class="flex items-center justify-between py-2.5">
          <dt class="text-ink-subtle">Last Cached</dt>
          <dd data-testid="diagnostics-cached-at" class="font-semibold text-ink tabular-nums">
            {{ lastCachedLabel }}
          </dd>
        </div>
      </dl>

      <div class="space-y-2.5 rounded-2xl border border-border bg-surface p-3.5">
        <p class="text-xs leading-relaxed text-ink-muted">
          If the screen looks stuck or out of date, clear cached data to reload a fresh copy from
          your household. Your pairing key and queued offline changes stay safe on this device.
        </p>
        <AppButton
          variant="secondary"
          block
          data-testid="clear-cache-reload-button"
          :disabled="busy"
          @click="emit('clearCacheAndReload')"
        >
          <RefreshCw class="mr-1.5 h-4 w-4" />
          Clear cache &amp; reload
        </AppButton>
      </div>
    </div>
  </AppSheet>
</template>
