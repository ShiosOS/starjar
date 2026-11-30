<script setup lang="ts">
import { Sparkles } from "@lucide/vue";
import { computed, ref } from "vue";
import type { HealthClientPort } from "../../application/health/health-port";
import type { HealthStatus } from "../../domain/shared/health";

const props = defineProps<{
  healthClient: HealthClientPort;
}>();

const health = ref<HealthStatus | null>(null);
const errorMessage = ref<string | null>(null);
const checking = ref(false);

const statusLabel = computed(() => {
  if (checking.value) {
    return "Checking connection...";
  }
  if (errorMessage.value !== null) {
    return errorMessage.value;
  }
  if (health.value !== null) {
    return `Online (SQLite DO ready)`;
  }
  return "Ready to check connection";
});

async function runHealthCheck(): Promise<void> {
  checking.value = true;
  errorMessage.value = null;
  try {
    health.value = await props.healthClient.checkHealth();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Unable to reach service.";
  } finally {
    checking.value = false;
  }
}
</script>

<template>
  <main class="safe-top safe-bottom mx-auto flex min-h-dvh max-w-md flex-col justify-between px-5">
    <header class="flex items-center gap-3 py-4">
      <div
        class="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-900/90 text-amber-300 shadow-lg shadow-indigo-950/50"
      >
        <Sparkles class="h-5 w-5" />
      </div>
      <div>
        <h1 class="text-lg font-semibold tracking-tight text-slate-50">Our Points</h1>
        <p class="text-xs text-slate-400">Private encrypted couples PWA</p>
      </div>
    </header>

    <section class="rounded-3xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
      <p class="text-sm font-medium text-slate-200">System Status</p>
      <p class="mt-2 text-sm text-slate-400">{{ statusLabel }}</p>

      <button
        type="button"
        :disabled="checking"
        class="mt-5 w-full rounded-2xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
        @click="runHealthCheck"
      >
        {{ checking ? "Checking..." : "Check Edge Health" }}
      </button>
    </section>

    <footer class="py-3 text-center text-xs text-slate-500">
      iOS &amp; Android PWA Walking Skeleton
    </footer>
  </main>
</template>
