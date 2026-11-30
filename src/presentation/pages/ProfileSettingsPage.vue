<script setup lang="ts">
import { KeyRound, ShieldCheck, SlidersHorizontal } from "@lucide/vue";
import { computed, ref } from "vue";
import type { QrCodeGeneratorPort } from "../../application/household/household-client-port";
import type { HouseholdProfile, HouseholdSnapshot } from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import PairingKeyModal from "../components/PairingKeyModal.vue";
import AppButton from "../components/ui/AppButton.vue";
import AppCard from "../components/ui/AppCard.vue";
import AppInput from "../components/ui/AppInput.vue";

const props = defineProps<{
  currentSlot: PartnerSlot;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  rawKey: Uint8Array;
  qrGenerator: QrCodeGeneratorPort;
  initiallyShowPairing: boolean;
  busy: boolean;
  errorMessage: string | null;
  savedNotice: string | null;
}>();

const emit = defineEmits<{
  saveProfile: [profile: HouseholdProfile];
}>();

const showPairing = ref(props.initiallyShowPairing);
const partnerAName = ref(props.profile.partnerAName);
const partnerBName = ref(props.profile.partnerBName);
const assignerRoleLabel = ref(props.profile.assignerRoleLabel);
const earnerRoleLabel = ref(props.profile.earnerRoleLabel);
const currencyName = ref(props.profile.currencyName);
const currencyEmoji = ref(props.profile.currencyEmoji);

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);

const activePartnerName = computed(() =>
  props.currentSlot === "partner_a" ? props.profile.partnerAName : props.profile.partnerBName,
);

const activeRoleLabel = computed(() =>
  isAssigner.value ? props.profile.assignerRoleLabel : props.profile.earnerRoleLabel,
);

function submitProfile(): void {
  emit("saveProfile", {
    partnerAName: partnerAName.value,
    partnerBName: partnerBName.value,
    assignerRoleLabel: assignerRoleLabel.value,
    earnerRoleLabel: earnerRoleLabel.value,
    currencyName: currencyName.value,
    currencyEmoji: currencyEmoji.value,
  });
}
</script>

<template>
  <div class="space-y-4">
    <AppCard class="space-y-3">
      <div class="flex items-center justify-between gap-3">
        <div>
          <p class="text-xs font-medium text-ink-subtle">
            {{ activePartnerName }} &middot; {{ activeRoleLabel }}
          </p>
          <p class="mt-1 text-3xl font-bold tracking-tight text-ink">
            {{ household.balance }}
            <span class="text-base font-medium text-ink-muted">
              {{ profile.currencyEmoji }} {{ profile.currencyName }}
            </span>
          </p>
        </div>
        <div
          class="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-xs font-medium text-positive"
        >
          <ShieldCheck class="h-3.5 w-3.5" />
          <span>E2EE</span>
        </div>
      </div>

      <AppButton variant="secondary" size="sm" @click="showPairing = !showPairing">
        <KeyRound class="mr-1.5 h-3.5 w-3.5" />
        {{ showPairing ? "Hide Pairing QR & Recovery Key" : "Pair Second Phone / Recovery Key" }}
      </AppButton>
    </AppCard>

    <PairingKeyModal
      v-if="showPairing"
      :raw-key="rawKey"
      :qr-generator="qrGenerator"
      @close="showPairing = false"
    />

    <AppCard class="space-y-4">
      <div class="flex items-center gap-2">
        <SlidersHorizontal class="h-4 w-4 text-accent" />
        <h2 class="text-sm font-semibold text-ink">Encrypted Household Labels</h2>
      </div>

      <form class="space-y-3" @submit.prevent="submitProfile">
        <div class="grid grid-cols-2 gap-3">
          <AppInput
            id="profile-partner-a"
            v-model="partnerAName"
            label="Partner A Name"
            :maxlength="40"
            :disabled="!isAssigner || busy"
          />
          <AppInput
            id="profile-partner-b"
            v-model="partnerBName"
            label="Partner B Name"
            :maxlength="40"
            :disabled="!isAssigner || busy"
          />
        </div>

        <div class="grid grid-cols-2 gap-3">
          <AppInput
            id="profile-assigner-label"
            v-model="assignerRoleLabel"
            label="Assigner Title"
            :maxlength="32"
            :disabled="!isAssigner || busy"
          />
          <AppInput
            id="profile-earner-label"
            v-model="earnerRoleLabel"
            label="Earner Title"
            :maxlength="32"
            :disabled="!isAssigner || busy"
          />
        </div>

        <div class="grid grid-cols-3 gap-3">
          <div class="col-span-2">
            <AppInput
              id="profile-currency-name"
              v-model="currencyName"
              label="Currency Name"
              :maxlength="24"
              :disabled="!isAssigner || busy"
            />
          </div>
          <AppInput
            id="profile-currency-emoji"
            v-model="currencyEmoji"
            label="Emoji"
            :maxlength="12"
            :disabled="!isAssigner || busy"
          />
        </div>

        <p v-if="!isAssigner" class="text-xs text-ink-subtle">
          Only the current {{ profile.assignerRoleLabel }} can edit household labels.
        </p>

        <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
          {{ errorMessage }}
        </p>

        <p v-if="savedNotice !== null" class="text-xs text-positive">
          {{ savedNotice }}
        </p>

        <AppButton v-if="isAssigner" type="submit" block :disabled="busy">
          {{ busy ? "Encrypting & Saving..." : "Save Encrypted Labels" }}
        </AppButton>
      </form>
    </AppCard>
  </div>
</template>
