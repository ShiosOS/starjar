<script setup lang="ts">
import { Check, Copy, KeyRound, X } from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import type { QrCodeGeneratorPort } from "../../application/household/household-client-port";
import { encodeRecoveryKey, formatQrPayload } from "../../domain/privacy/recovery-key";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  rawKey: Uint8Array;
  qrGenerator: QrCodeGeneratorPort;
}>();

const emit = defineEmits<{
  close: [];
}>();

const qrDataUrl = ref<string | null>(null);
const copied = ref(false);

const recoveryKey = computed(() => encodeRecoveryKey(props.rawKey));

async function generateQr(): Promise<void> {
  qrDataUrl.value = await props.qrGenerator.toDataUrl(formatQrPayload(props.rawKey));
}

async function copyRecoveryKey(): Promise<void> {
  try {
    await window.navigator.clipboard.writeText(recoveryKey.value);
    copied.value = true;
    window.setTimeout(() => {
      copied.value = false;
    }, 2000);
  } catch {
    copied.value = false;
  }
}

onMounted(() => {
  void generateQr();
});
</script>

<template>
  <AppCard class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <KeyRound class="h-4 w-4 text-warning" />
        <h2 class="text-sm font-semibold text-ink">Pair Partner &amp; Recovery Key</h2>
      </div>
      <AppButton variant="ghost" size="sm" aria-label="Close pairing key" @click="emit('close')">
        <X class="h-4 w-4" />
      </AppButton>
    </div>

    <p class="text-xs leading-relaxed text-ink-subtle">
      Scan this QR code from your partner's phone inside Our Points, or save the Recovery Key in
      your password manager. Your encryption key never leaves your devices.
    </p>

    <div class="flex justify-center">
      <div class="rounded-2xl bg-white p-3 shadow-md">
        <img
          v-if="qrDataUrl !== null"
          :src="qrDataUrl"
          alt="Household pairing QR code"
          class="h-48 w-48"
        />
        <div
          v-else
          class="flex h-48 w-48 items-center justify-center text-xs font-medium text-surface"
        >
          Generating QR...
        </div>
      </div>
    </div>

    <div class="rounded-2xl border border-border bg-surface p-3">
      <p class="text-xs font-medium text-ink-subtle">Recovery Key (Base32 + CRC-16)</p>
      <p
        data-testid="recovery-key-value"
        class="mt-1.5 font-mono text-xs leading-relaxed break-all text-ink select-all"
      >
        {{ recoveryKey }}
      </p>
    </div>

    <AppButton variant="secondary" block @click="copyRecoveryKey">
      <Check v-if="copied" class="mr-2 h-4 w-4" />
      <Copy v-else class="mr-2 h-4 w-4" />
      {{ copied ? "Copied Recovery Key" : "Copy Recovery Key" }}
    </AppButton>
  </AppCard>
</template>
