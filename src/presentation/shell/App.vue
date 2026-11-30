<script setup lang="ts">
import { Sparkles } from "@lucide/vue";
import { onMounted, ref } from "vue";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  PlatformInfoPort,
  QrCodeGeneratorPort,
  QrDecoderPort,
} from "../../application/household/household-client-port";
import type {
  HouseholdSessionService,
  SessionViewState,
} from "../../application/household/household-session";
import type { HouseholdProfile } from "../../domain/household/household";
import type { AuthenticatedPartner, PartnerSlot } from "../../domain/household/partner-slot";
import DevPartnerSwitcher from "../components/DevPartnerSwitcher.vue";
import AppCard from "../components/ui/AppCard.vue";
import OnboardingPage from "../pages/OnboardingPage.vue";
import ProfileSettingsPage from "../pages/ProfileSettingsPage.vue";

const props = defineProps<{
  authClient: AuthSessionClientPort;
  sessionService: HouseholdSessionService;
  qrGenerator: QrCodeGeneratorPort;
  qrDecoder: QrDecoderPort;
  platform: PlatformInfoPort;
}>();

const partner = ref<AuthenticatedPartner | null>(null);
const session = ref<SessionViewState | null>(null);
const loading = ref(true);
const busy = ref(false);
const errorMessage = ref<string | null>(null);
const savedNotice = ref<string | null>(null);
const justInitialized = ref(false);

const showIosInstallGuide = props.platform.isIosNonStandalone();

async function loadAll(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  savedNotice.value = null;
  try {
    const currentPartner = await props.authClient.getCurrentPartner();
    partner.value = currentPartner;
    session.value = await props.sessionService.load(currentPartner);
  } catch (error) {
    partner.value = null;
    session.value = null;
    errorMessage.value = error instanceof Error ? error.message : "Unable to load session.";
  } finally {
    loading.value = false;
  }
}

async function switchDevPartner(slot: PartnerSlot): Promise<void> {
  justInitialized.value = false;
  props.authClient.setDevPartnerOverride(slot);
  await loadAll();
}

async function handleInitialize(payload: {
  assignerSlot: PartnerSlot;
  profile: HouseholdProfile;
}): Promise<void> {
  if (partner.value === null) {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    session.value = await props.sessionService.initialize(
      partner.value,
      payload.assignerSlot,
      payload.profile,
    );
    justInitialized.value = true;
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Initialization failed.";
  } finally {
    busy.value = false;
  }
}

async function handlePair(rawInput: string): Promise<void> {
  if (partner.value === null || session.value?.kind !== "needs_pairing") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  try {
    session.value = await props.sessionService.pairWithKeyInput(
      partner.value,
      session.value.household,
      rawInput,
    );
    justInitialized.value = false;
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Pairing failed.";
  } finally {
    busy.value = false;
  }
}

async function handleSaveProfile(profile: HouseholdProfile): Promise<void> {
  if (partner.value === null || session.value?.kind !== "ready") {
    return;
  }
  busy.value = true;
  errorMessage.value = null;
  savedNotice.value = null;
  try {
    session.value = await props.sessionService.updateProfile(
      partner.value,
      session.value.rawKey,
      profile,
    );
    savedNotice.value = "Encrypted labels saved.";
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to save labels.";
  } finally {
    busy.value = false;
  }
}

onMounted(() => {
  void loadAll();
});
</script>

<template>
  <main class="mx-auto flex min-h-dvh max-w-md flex-col justify-between px-5 safe-top safe-bottom">
    <div class="space-y-4">
      <header class="space-y-3 py-4">
        <div class="flex items-center gap-3">
          <div
            class="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-warning shadow-md"
          >
            <Sparkles class="h-5 w-5" />
          </div>
          <div>
            <h1 class="text-lg font-semibold tracking-tight text-ink">Our Points</h1>
            <p class="text-xs text-ink-subtle">Private end-to-end encrypted couples PWA</p>
          </div>
        </div>

        <DevPartnerSwitcher
          v-if="partner !== null && partner.devMode"
          :active-slot="partner.slot"
          :busy="loading || busy"
          @select="switchDevPartner"
        />
      </header>

      <AppCard v-if="loading">
        <p class="text-sm text-ink-muted">Loading encrypted household...</p>
      </AppCard>

      <AppCard v-else-if="partner === null || session === null">
        <p class="text-sm text-danger">{{ errorMessage ?? "Unable to reach household." }}</p>
      </AppCard>

      <OnboardingPage
        v-else-if="session.kind === 'uninitialized'"
        mode="uninitialized"
        :current-slot="partner.slot"
        :show-ios-install-guide="showIosInstallGuide"
        :busy="busy"
        :error-message="errorMessage"
        :qr-decoder="qrDecoder"
        @initialize="handleInitialize"
        @pair="handlePair"
      />

      <OnboardingPage
        v-else-if="session.kind === 'needs_pairing'"
        mode="needs_pairing"
        :current-slot="partner.slot"
        :household="session.household"
        :show-ios-install-guide="showIosInstallGuide"
        :busy="busy"
        :error-message="errorMessage"
        :qr-decoder="qrDecoder"
        @initialize="handleInitialize"
        @pair="handlePair"
      />

      <ProfileSettingsPage
        v-else
        :key="`${partner.slot}-${session.household.version}`"
        :current-slot="partner.slot"
        :household="session.household"
        :profile="session.profile"
        :raw-key="session.rawKey"
        :qr-generator="qrGenerator"
        :initially-show-pairing="justInitialized"
        :busy="busy"
        :error-message="errorMessage"
        :saved-notice="savedNotice"
        @save-profile="handleSaveProfile"
      />
    </div>

    <footer class="py-4 text-center text-xs text-ink-subtle">
      iOS &amp; Android PWA &middot; AES-256-GCM End-to-End Encrypted
    </footer>
  </main>
</template>
