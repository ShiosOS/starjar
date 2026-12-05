<script setup lang="ts">
import { EyeOff, KeyRound, Lock, ShieldCheck, Unlock } from "@lucide/vue";
import { ref } from "vue";
import type { PrivacyLockConfig } from "../../../shared/domain/device/device-preferences";
import AppButton from "./ui/AppButton.vue";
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

const editingPin = ref(false);
const pinDraft = ref("");
const localError = ref<string | null>(null);

function startPinEdit(): void {
  editingPin.value = true;
  pinDraft.value = "";
  localError.value = null;
}

function cancelPinEdit(): void {
  editingPin.value = false;
  pinDraft.value = "";
  localError.value = null;
}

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
  editingPin.value = false;
  pinDraft.value = "";
  localError.value = null;
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex items-center justify-between gap-3">
      <div class="flex items-center gap-2.5">
        <EyeOff class="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <div>
          <p class="text-xs font-semibold text-ink">Blur screen on app switch</p>
          <p class="text-[11px] text-ink-subtle">Hides Starjar in your app switcher</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-label="Toggle background blur"
        :aria-checked="config.blurOnBackground"
        :disabled="busy"
        :class="[
          'relative inline-flex h-6 w-11 shrink-0 touch-manipulation items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50',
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

    <div class="space-y-3 border-t border-border pt-4">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2.5">
          <Lock class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <div>
            <p class="text-xs font-semibold text-ink">4-digit PIN lock</p>
            <p class="text-[11px] text-ink-subtle">
              {{
                config.pinEnabled
                  ? "Required when returning to Starjar on this device"
                  : "Optional PIN to unlock Starjar on this device"
              }}
            </p>
          </div>
        </div>
        <span
          v-if="config.pinEnabled"
          class="rounded-full bg-positive-soft px-2.5 py-0.5 text-xs font-medium text-positive"
        >
          Active
        </span>
        <span
          v-else
          class="rounded-full bg-surface px-2.5 py-0.5 text-xs font-medium text-ink-subtle"
        >
          Off
        </span>
      </div>

      <form v-if="editingPin" class="space-y-2.5" @submit.prevent="submitPin">
        <AppInput
          id="privacy-pin-setup"
          :model-value="pinDraft"
          type="password"
          inputmode="numeric"
          autocomplete="off"
          :label="config.pinEnabled ? 'New 4-digit PIN' : 'Choose a 4-digit PIN'"
          placeholder="1234"
          :maxlength="4"
          :disabled="busy"
          digits-only
          @update:model-value="handlePinInput"
        />

        <p v-if="localError !== null" role="alert" class="text-xs text-danger">
          {{ localError }}
        </p>

        <div class="grid grid-cols-2 gap-2">
          <AppButton type="button" variant="secondary" size="sm" @click="cancelPinEdit">
            Cancel
          </AppButton>
          <AppButton type="submit" size="sm" :disabled="busy || pinDraft.length !== 4">
            <ShieldCheck class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {{ config.pinEnabled ? "Update PIN" : "Save PIN" }}
          </AppButton>
        </div>
      </form>

      <div v-else class="flex flex-wrap gap-2">
        <AppButton
          v-if="!config.pinEnabled"
          type="button"
          size="sm"
          block
          data-testid="start-pin-setup-button"
          :disabled="busy"
          @click="startPinEdit"
        >
          <KeyRound class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Set 4-digit PIN
        </AppButton>

        <template v-else>
          <AppButton
            type="button"
            variant="secondary"
            size="sm"
            :disabled="busy"
            @click="emit('lockNow')"
          >
            <Lock class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Lock now
          </AppButton>
          <AppButton
            type="button"
            variant="secondary"
            size="sm"
            data-testid="start-pin-setup-button"
            :disabled="busy"
            @click="startPinEdit"
          >
            Change PIN
          </AppButton>
          <AppButton
            type="button"
            variant="ghost"
            size="sm"
            :disabled="busy"
            @click="emit('disablePin')"
          >
            <Unlock class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Remove PIN
          </AppButton>
        </template>
      </div>
    </div>
  </div>
</template>
