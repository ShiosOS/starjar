<script setup lang="ts">
import { KeyRound, QrCode, Sparkles } from "@lucide/vue";
import { ref } from "vue";
import type { QrDecoderPort } from "../../application/household/household-client-port";
import {
  DEFAULT_HOUSEHOLD_PROFILE,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import IosInstallGuide from "../components/IosInstallGuide.vue";
import QrScannerPanel from "../components/QrScannerPanel.vue";
import AppButton from "../components/ui/AppButton.vue";
import AppCard from "../components/ui/AppCard.vue";
import AppInput from "../components/ui/AppInput.vue";

const props = defineProps<{
  mode: "uninitialized" | "needs_pairing";
  currentSlot: PartnerSlot;
  household?: HouseholdSnapshot;
  showIosInstallGuide: boolean;
  busy: boolean;
  errorMessage: string | null;
  qrDecoder: QrDecoderPort;
}>();

const emit = defineEmits<{
  initialize: [payload: { assignerSlot: PartnerSlot; profile: HouseholdProfile }];
  pair: [rawInput: string];
}>();

const iosGuideDismissed = ref(false);
const scannerOpen = ref(false);

const assignerSlot = ref<PartnerSlot>(props.currentSlot);
const partnerAName = ref(DEFAULT_HOUSEHOLD_PROFILE.partnerAName);
const partnerBName = ref(DEFAULT_HOUSEHOLD_PROFILE.partnerBName);
const assignerRoleLabel = ref(DEFAULT_HOUSEHOLD_PROFILE.assignerRoleLabel);
const earnerRoleLabel = ref(DEFAULT_HOUSEHOLD_PROFILE.earnerRoleLabel);
const currencyName = ref(DEFAULT_HOUSEHOLD_PROFILE.currencyName);
const currencyEmoji = ref(DEFAULT_HOUSEHOLD_PROFILE.currencyEmoji);

const recoveryInput = ref("");

function submitInit(): void {
  emit("initialize", {
    assignerSlot: assignerSlot.value,
    profile: {
      partnerAName: partnerAName.value,
      partnerBName: partnerBName.value,
      assignerRoleLabel: assignerRoleLabel.value,
      earnerRoleLabel: earnerRoleLabel.value,
      currencyName: currencyName.value,
      currencyEmoji: currencyEmoji.value,
    },
  });
}

function submitPair(): void {
  emit("pair", recoveryInput.value);
}

function handleQrScanned(payload: string): void {
  scannerOpen.value = false;
  recoveryInput.value = payload;
  emit("pair", payload);
}

function roleChoiceClass(slot: PartnerSlot): string {
  return assignerSlot.value === slot
    ? "border-accent bg-accent-soft text-ink"
    : "border-border bg-surface text-ink-muted";
}
</script>

<template>
  <div class="space-y-4">
    <IosInstallGuide
      v-if="showIosInstallGuide && !iosGuideDismissed"
      @dismiss="iosGuideDismissed = true"
    />

    <AppCard v-if="mode === 'uninitialized'" class="space-y-4">
      <div class="flex items-center gap-2">
        <Sparkles class="h-4 w-4 text-warning" />
        <h2 class="text-base font-semibold text-ink">Set Up Your Private Household</h2>
      </div>
      <p class="text-xs leading-relaxed text-ink-subtle">
        We'll generate a random 256-bit encryption key on this device. All names, role labels,
        quests, and rewards are encrypted end-to-end before leaving your phone.
      </p>

      <form class="space-y-3" @submit.prevent="submitInit">
        <div class="space-y-1.5">
          <span class="block text-xs font-medium text-ink-muted">Who starts as Assigner?</span>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              :class="[
                'rounded-2xl border px-3 py-2.5 text-xs font-semibold transition',
                roleChoiceClass('partner_a'),
              ]"
              @click="assignerSlot = 'partner_a'"
            >
              Partner A
            </button>
            <button
              type="button"
              :class="[
                'rounded-2xl border px-3 py-2.5 text-xs font-semibold transition',
                roleChoiceClass('partner_b'),
              ]"
              @click="assignerSlot = 'partner_b'"
            >
              Partner B
            </button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <AppInput
            id="init-partner-a"
            v-model="partnerAName"
            label="Partner A Name"
            :maxlength="40"
            :disabled="busy"
          />
          <AppInput
            id="init-partner-b"
            v-model="partnerBName"
            label="Partner B Name"
            :maxlength="40"
            :disabled="busy"
          />
        </div>

        <div class="grid grid-cols-2 gap-3">
          <AppInput
            id="init-assigner-label"
            v-model="assignerRoleLabel"
            label="Assigner Title"
            :maxlength="32"
            :disabled="busy"
          />
          <AppInput
            id="init-earner-label"
            v-model="earnerRoleLabel"
            label="Earner Title"
            :maxlength="32"
            :disabled="busy"
          />
        </div>

        <div class="grid grid-cols-3 gap-3">
          <div class="col-span-2">
            <AppInput
              id="init-currency-name"
              v-model="currencyName"
              label="Currency Name"
              :maxlength="24"
              :disabled="busy"
            />
          </div>
          <AppInput
            id="init-currency-emoji"
            v-model="currencyEmoji"
            label="Emoji"
            :maxlength="12"
            :disabled="busy"
          />
        </div>

        <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
          {{ errorMessage }}
        </p>

        <AppButton type="submit" block :disabled="busy">
          {{ busy ? "Creating Encrypted Household..." : "Create Household & Encryption Key" }}
        </AppButton>
      </form>
    </AppCard>

    <template v-else>
      <QrScannerPanel
        v-if="scannerOpen"
        :qr-decoder="qrDecoder"
        @scanned="handleQrScanned"
        @close="scannerOpen = false"
      />

      <AppCard class="space-y-4">
        <div class="flex items-center gap-2">
          <KeyRound class="h-4 w-4 text-warning" />
          <h2 class="text-base font-semibold text-ink">Pair This Device</h2>
        </div>
        <p class="text-xs leading-relaxed text-ink-subtle">
          Your household is already initialized and end-to-end encrypted. Scan the QR code on your
          partner's phone or paste your Recovery Key below to unlock.
        </p>

        <AppButton
          v-if="!scannerOpen"
          variant="secondary"
          block
          :disabled="busy"
          @click="scannerOpen = true"
        >
          <QrCode class="mr-2 h-4 w-4" />
          Scan Pairing QR Code
        </AppButton>

        <form class="space-y-3" @submit.prevent="submitPair">
          <AppInput
            id="pair-recovery-key"
            v-model="recoveryInput"
            label="Or Paste Recovery Key"
            placeholder="XXXXX-XXXXX-XXXXX-..."
            :maxlength="120"
            :disabled="busy"
            monospace
          />

          <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
            {{ errorMessage }}
          </p>

          <AppButton type="submit" block :disabled="busy || recoveryInput.trim().length === 0">
            {{ busy ? "Verifying & Decrypting..." : "Unlock Household" }}
          </AppButton>
        </form>
      </AppCard>
    </template>
  </div>
</template>
