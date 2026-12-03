<script setup lang="ts">
import { EyeOff, Lock, ShieldCheck, Unlock } from "@lucide/vue";
import { ref } from "vue";
import type { PrivacyLockConfig } from "../../../shared/domain/device/device-preferences";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";
import AppInput from "./ui/AppInput.vue";

const props = defineProps<{
  config: PrivacyLockConfig;
  busy: boolean;
}>();

const emit = defineEmits<{
  enablePin: [payload: { pin: string; blurOnBackground: boolean }];
  disablePin: [];
  toggleBlur: [enabled: boolean];
  lockNow: [];
}>();

const pinDraft = ref("");
const localError = ref<string | null>(null);

function handlePinInput(value: string): void {
  pinDraft.value = value.replace(/\D/g, "").slice(0, 4);
  localError.value = null;
}

function submitPin(): void {
  if (!/^\d{4}$/.test(pinDraft.value)) {
    localError.value = "Enter a 4-digit numeric PIN.";
    return;
  }
  emit("enablePin", {
    pin: pinDraft.value,
    blurOnBackground: props.config.pinEnabled ? props.config.blurOnBackground : true,
  });
  pinDraft.value = "";
  localError.value = null;
}
</script>

<template>
  <AppCard class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <Lock class="h-4 w-4 text-accent" />
        <h3 class="text-sm font-semibold text-ink">On-device privacy lock</h3>
      </div>
      <span
        v-if="config.pinEnabled"
        class="rounded-full bg-positive-soft px-2.5 py-0.5 text-xs font-medium text-positive"
      >
        PIN active
      </span>
      <span
        v-else
        class="rounded-full bg-surface px-2.5 py-0.5 text-xs font-medium text-ink-subtle"
      >
        Off
      </span>
    </div>

    <p class="text-xs leading-relaxed text-ink-subtle">
      Hide the screen when switching apps or require a 4-digit PIN on this device.
    </p>

    <div class="flex items-center justify-between gap-2 border-t border-border pt-3">
      <div class="flex items-center gap-2">
        <EyeOff class="h-4 w-4 text-warning" />
        <div>
          <p class="text-xs font-semibold text-ink">Blur screen on app switch</p>
          <p class="text-[11px] text-ink-subtle">Hides the screen when you switch apps</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-label="Toggle background blur"
        :aria-checked="config.blurOnBackground"
        :disabled="busy"
        :class="[
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
          config.blurOnBackground ? 'bg-accent' : 'bg-border',
        ]"
        @click="emit('toggleBlur', !config.blurOnBackground)"
      >
        <span
          :class="[
            'inline-block h-4 w-4 rounded-full bg-white transition-transform',
            config.blurOnBackground ? 'translate-x-6' : 'translate-x-1',
          ]"
        />
      </button>
    </div>

    <form class="space-y-2.5 border-t border-border pt-3" @submit.prevent="submitPin">
      <AppInput
        id="privacy-pin-setup"
        :model-value="pinDraft"
        type="password"
        inputmode="numeric"
        autocomplete="off"
        :label="config.pinEnabled ? 'Change 4-digit PIN' : 'Set 4-digit PIN'"
        placeholder="••••"
        :maxlength="4"
        :disabled="busy"
        digits-only
        @update:model-value="handlePinInput"
      />

      <p v-if="localError !== null" role="alert" class="text-xs text-danger">
        {{ localError }}
      </p>

      <div class="flex flex-wrap gap-2">
        <AppButton type="submit" size="sm" :disabled="busy || pinDraft.length !== 4">
          <ShieldCheck class="mr-1.5 h-3.5 w-3.5" />
          {{ config.pinEnabled ? "Update PIN" : "Enable 4-digit PIN" }}
        </AppButton>

        <AppButton
          v-if="config.pinEnabled"
          type="button"
          variant="secondary"
          size="sm"
          :disabled="busy"
          @click="emit('lockNow')"
        >
          <Lock class="mr-1.5 h-3.5 w-3.5" />
          Lock now
        </AppButton>

        <AppButton
          v-if="config.pinEnabled"
          type="button"
          variant="ghost"
          size="sm"
          :disabled="busy"
          @click="emit('disablePin')"
        >
          <Unlock class="mr-1.5 h-3.5 w-3.5" />
          Remove PIN
        </AppButton>
      </div>
    </form>
  </AppCard>
</template>
