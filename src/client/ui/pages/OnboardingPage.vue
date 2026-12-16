<script setup lang="ts">
import { KeyRound, QrCode, Sparkles } from "@lucide/vue";
import { ref } from "vue";
import {
  DEFAULT_HOUSEHOLD_PROFILE,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import type { QrDecoderPort } from "../../application/ports";
import HouseholdProfileFields from "../components/HouseholdProfileFields.vue";
import IosInstallGuide from "../components/IosInstallGuide.vue";
import QrScannerPanel from "../components/QrScannerPanel.vue";
import AppButton from "../components/ui/AppButton.vue";
import AppCard from "../components/ui/AppCard.vue";
import AppInput from "../components/ui/AppInput.vue";

const props = defineProps<{
  mode: "uninitialized" | "needs_pairing";
  currentSlot: MemberSlot;
  household?: HouseholdSnapshot;
  showIosInstallGuide: boolean;
  busy: boolean;
  errorMessage: string | null;
  qrDecoder: QrDecoderPort;
}>();

const emit = defineEmits<{
  initialize: [payload: { assignerSlot: MemberSlot; profile: HouseholdProfile }];
  pair: [rawInput: string];
}>();

const iosGuideDismissed = ref(false);
const scannerOpen = ref(false);

const assignerSlot = ref<MemberSlot>(props.currentSlot);
const profileDraft = ref<HouseholdProfile>({ ...DEFAULT_HOUSEHOLD_PROFILE });

const recoveryInput = ref("");

function submitInit(): void {
  if (props.busy) {
    return;
  }
  emit("initialize", {
    assignerSlot: assignerSlot.value,
    profile: { ...profileDraft.value },
  });
}

function submitPair(): void {
  if (props.busy || recoveryInput.value.trim().length === 0) {
    return;
  }
  emit("pair", recoveryInput.value);
}

function handleQrScanned(payload: string): void {
  scannerOpen.value = false;
  recoveryInput.value = payload;
  emit("pair", payload);
}

function roleChoiceClass(slot: MemberSlot): string {
  return assignerSlot.value === slot
    ? "border-accent bg-accent-soft text-ink"
    : "border-border bg-surface text-ink-muted hover:text-ink";
}
</script>

<template>
  <div class="space-y-4">
    <IosInstallGuide
      v-if="showIosInstallGuide && !iosGuideDismissed"
      @dismiss="iosGuideDismissed = true"
    />

    <AppCard v-if="mode === 'uninitialized'" class="space-y-5">
      <div>
        <div class="flex items-center gap-2">
          <Sparkles class="h-4 w-4 text-accent" aria-hidden="true" />
          <h2 class="text-xl font-bold tracking-tight text-ink">Set up your jar</h2>
        </div>
        <p class="mt-1 text-sm leading-relaxed text-ink-muted">
          Choose a preset or enter your own names, roles, and currency.
        </p>
      </div>

      <form class="space-y-4" @submit.prevent="submitInit">
        <div class="space-y-1.5">
          <span class="block text-xs font-semibold text-ink-muted">
            Who starts as {{ profileDraft.assignerRoleLabel }}?
          </span>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              :class="[
                'rounded-[14px] border px-3 py-2.5 text-xs font-semibold transition',
                roleChoiceClass('member_a'),
              ]"
              @click="assignerSlot = 'member_a'"
            >
              {{ profileDraft.memberAName.trim() || "Member A" }}
            </button>
            <button
              type="button"
              :class="[
                'rounded-[14px] border px-3 py-2.5 text-xs font-semibold transition',
                roleChoiceClass('member_b'),
              ]"
              @click="assignerSlot = 'member_b'"
            >
              {{ profileDraft.memberBName.trim() || "Member B" }}
            </button>
          </div>
        </div>

        <HouseholdProfileFields
          v-model="profileDraft"
          id-prefix="init"
          :disabled="busy"
          collapsible-labels
        />

        <p v-if="errorMessage !== null" role="alert" class="text-xs font-medium text-danger">
          {{ errorMessage }}
        </p>

        <AppButton type="submit" block class="min-h-12 text-base" :disabled="busy">
          {{ busy ? "Setting up..." : "Start household" }}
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

      <AppCard class="space-y-5">
        <div>
          <div class="flex items-center gap-2">
            <KeyRound class="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 class="text-xl font-bold tracking-tight text-ink">Join your household</h2>
          </div>
          <p class="mt-1 text-sm leading-relaxed text-ink-muted">
            Scan the QR code from the other device or paste your backup code below.
          </p>
        </div>

        <AppButton
          v-if="!scannerOpen"
          variant="secondary"
          block
          class="min-h-11"
          :disabled="busy"
          @click="scannerOpen = true"
        >
          <QrCode class="mr-2 h-4 w-4" aria-hidden="true" />
          Scan QR code
        </AppButton>

        <form class="space-y-4" @submit.prevent="submitPair">
          <AppInput
            id="pair-recovery-key"
            v-model="recoveryInput"
            label="Backup code"
            placeholder="XXXXX-XXXXX-XXXXX-..."
            :maxlength="120"
            :disabled="busy"
            monospace
          />

          <p v-if="errorMessage !== null" role="alert" class="text-xs font-medium text-danger">
            {{ errorMessage }}
          </p>

          <AppButton
            type="submit"
            block
            class="min-h-12 text-base"
            :disabled="busy || recoveryInput.trim().length === 0"
          >
            {{ busy ? "Joining..." : "Join household" }}
          </AppButton>
        </form>
      </AppCard>
    </template>
  </div>
</template>
