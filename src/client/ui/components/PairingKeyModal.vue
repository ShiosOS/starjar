<script setup lang="ts">
import { Check, Copy } from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import { useApp } from "../stores/use-app";
import AppButton from "./ui/AppButton.vue";

const { controller } = useApp();

const qrDataUrl = ref<string | null>(null);
const copied = ref(false);

const recoveryKey = computed(() => controller.getRecoveryKey() ?? "");

async function generateQr(): Promise<void> {
  qrDataUrl.value = await controller.generatePairingQr();
}

async function copyRecoveryKey(): Promise<void> {
  if (recoveryKey.value.length === 0) {
    return;
  }
  try {
    await window.navigator.clipboard.writeText(recoveryKey.value);
    copied.value = true;
  } catch (_error) {
    copied.value = false;
  }
}

onMounted(() => {
  void generateQr();
});
</script>

<template>
  <div class="space-y-4">
    <div class="flex justify-center">
      <div class="rounded-md border border-border bg-white p-3">
        <img
          v-if="qrDataUrl !== null"
          :src="qrDataUrl"
          width="192"
          height="192"
          alt="Household pairing QR code"
          class="h-48 w-48"
        />
        <div
          v-else
          class="flex h-48 w-48 items-center justify-center rounded-md bg-surface-muted text-xs font-medium text-ink-muted"
        >
          Generating QR...
        </div>
      </div>
    </div>

    <div class="rounded-md border border-border bg-surface p-3.5">
      <p class="text-xs font-medium text-ink-subtle">Backup code</p>
      <p
        data-testid="recovery-key-value"
        translate="no"
        class="mt-1.5 font-mono text-xs leading-relaxed break-all text-ink select-all"
      >
        {{ recoveryKey }}
      </p>
    </div>

    <AppButton variant="secondary" block @click="copyRecoveryKey">
      <Check v-if="copied" class="mr-2 h-4 w-4" aria-hidden="true" />
      <Copy v-else class="mr-2 h-4 w-4" aria-hidden="true" />
      {{ copied ? "Backup code copied" : "Copy backup code" }}
    </AppButton>
  </div>
</template>
