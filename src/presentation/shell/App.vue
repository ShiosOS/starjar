<script setup lang="ts">
import { ShieldCheck, Sparkles } from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type { HealthClientPort } from "../../application/health/health-port";
import type { AuthenticatedPartner, PartnerSlot } from "../../domain/household/partner-slot";
import type { HealthStatus } from "../../domain/shared/health";
import DevPartnerSwitcher from "../components/DevPartnerSwitcher.vue";

const props = defineProps<{
  healthClient: HealthClientPort;
  authClient: AuthSessionClientPort;
}>();

const partner = ref<AuthenticatedPartner | null>(null);
const authError = ref<string | null>(null);
const loadingAuth = ref(true);

const health = ref<HealthStatus | null>(null);
const healthError = ref<string | null>(null);
const checkingHealth = ref(false);

const partnerLabel = computed(() => {
  if (loadingAuth.value) {
    return "Verifying edge session...";
  }
  if (authError.value !== null) {
    return authError.value;
  }
  if (partner.value === null) {
    return "Not signed in";
  }
  return partner.value.slot === "partner_a" ? "Signed in as Partner A" : "Signed in as Partner B";
});

const statusLabel = computed(() => {
  if (checkingHealth.value) {
    return "Checking connection...";
  }
  if (healthError.value !== null) {
    return healthError.value;
  }
  if (health.value !== null) {
    return "Online (SQLite DO ready)";
  }
  return "Ready to check connection";
});

async function loadPartnerSession(): Promise<void> {
  loadingAuth.value = true;
  authError.value = null;
  try {
    partner.value = await props.authClient.getCurrentPartner();
  } catch (error) {
    partner.value = null;
    authError.value = error instanceof Error ? error.message : "Authentication failed.";
  } finally {
    loadingAuth.value = false;
  }
}

async function switchDevPartner(slot: PartnerSlot): Promise<void> {
  props.authClient.setDevPartnerOverride(slot);
  await loadPartnerSession();
}

async function runHealthCheck(): Promise<void> {
  checkingHealth.value = true;
  healthError.value = null;
  try {
    health.value = await props.healthClient.checkHealth();
  } catch (error) {
    healthError.value = error instanceof Error ? error.message : "Unable to reach service.";
  } finally {
    checkingHealth.value = false;
  }
}

onMounted(() => {
  void loadPartnerSession();
});
</script>

<template>
  <main class="safe-top safe-bottom mx-auto flex min-h-dvh max-w-md flex-col justify-between px-5">
    <header class="space-y-3 py-4">
      <div class="flex items-center gap-3">
        <div
          class="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-900/90 text-amber-300 shadow-lg shadow-indigo-950/50"
        >
          <Sparkles class="h-5 w-5" />
        </div>
        <div>
          <h1 class="text-lg font-semibold tracking-tight text-slate-50">Our Points</h1>
          <p class="text-xs text-slate-400">Private encrypted couples PWA</p>
        </div>
      </div>

      <DevPartnerSwitcher
        v-if="partner !== null && partner.devMode"
        :active-slot="partner.slot"
        :busy="loadingAuth"
        @select="switchDevPartner"
      />
    </header>

    <div class="space-y-4">
      <section class="rounded-3xl border border-slate-800 bg-slate-900/80 p-5 shadow-xl">
        <div class="flex items-center gap-2 text-sm font-medium text-slate-200">
          <ShieldCheck class="h-4 w-4 text-emerald-400" />
          <span>Identity</span>
        </div>
        <p class="mt-2 text-sm text-slate-300">{{ partnerLabel }}</p>
      </section>

      <section class="rounded-3xl border border-slate-800 bg-slate-900/80 p-5 shadow-xl">
        <p class="text-sm font-medium text-slate-200">System Status</p>
        <p class="mt-2 text-sm text-slate-400">{{ statusLabel }}</p>

        <button
          type="button"
          :disabled="checkingHealth"
          class="mt-4 w-full rounded-2xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
          @click="runHealthCheck"
        >
          {{ checkingHealth ? "Checking..." : "Check Edge Health" }}
        </button>
      </section>
    </div>

    <footer class="py-3 text-center text-xs text-slate-500">
      iOS &amp; Android PWA &middot; End-to-End Encrypted
    </footer>
  </main>
</template>
