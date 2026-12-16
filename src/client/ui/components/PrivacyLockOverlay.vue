<script setup lang="ts">
import { Delete, Eye } from "@lucide/vue";
import { onMounted, onUnmounted, ref } from "vue";
import type {
  ThemeHeaderEmblem,
  ThemeMode,
} from "../../../shared/domain/device/device-preferences";
import StarJarIllustration from "./StarJarIllustration.vue";

const props = withDefaults(
  defineProps<{
    pinRequired: boolean;
    verifying: boolean;
    errorMessage: string | null;
    emblem?: ThemeHeaderEmblem;
    mode?: ThemeMode;
  }>(),
  {
    emblem: "antler_star",
    mode: "dark",
  },
);

const emit = defineEmits<{
  submitPin: [pin: string];
  dismissBlur: [];
}>();

const digits = ref("");

function pressDigit(digit: string): void {
  if (props.verifying || digits.value.length >= 4) {
    return;
  }
  digits.value += digit;
  if (digits.value.length === 4) {
    const attempt = digits.value;
    digits.value = "";
    emit("submitPin", attempt);
  }
}

function pressBackspace(): void {
  if (props.verifying || digits.value.length === 0) {
    return;
  }
  digits.value = digits.value.slice(0, -1);
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }
  if (!props.pinRequired) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      emit("dismissBlur");
    }
    return;
  }
  if (/^[0-9]$/.test(event.key)) {
    event.preventDefault();
    pressDigit(event.key);
  } else if (event.key === "Backspace") {
    event.preventDefault();
    pressBackspace();
  }
}

onMounted(() => {
  window.addEventListener("keydown", handleKeydown);
});

onUnmounted(() => {
  window.removeEventListener("keydown", handleKeydown);
});
</script>

<template>
  <Teleport to="body">
    <div
      data-testid="privacy-lock-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Starjar locked"
      class="sj-lock-backdrop fixed inset-0 z-[60] flex flex-col items-center justify-center px-6 safe-top safe-bottom"
    >
      <div class="flex w-full max-w-xs flex-col items-center text-center">
        <StarJarIllustration
          :emblem="emblem"
          :mode="mode"
          :balance="12"
          size="mini"
          :interactive="false"
          :show-marks="false"
        />

        <h2 class="mt-3 text-[22px] font-bold tracking-tight text-on-stage">
          {{ pinRequired ? "Enter PIN" : "Starjar locked" }}
        </h2>
        <p class="mt-1 text-sm text-on-stage-muted">
          {{
            pinRequired
              ? "Unlock your shared jar"
              : "Screen hidden while Starjar was in the background."
          }}
        </p>

        <template v-if="pinRequired">
          <div class="mt-5 flex justify-center gap-4.5" aria-label="PIN progress">
            <span
              v-for="idx in 4"
              :key="idx"
              :class="[
                'h-3.5 w-3.5 rounded-full border-2 border-on-stage transition-colors',
                digits.length >= idx ? 'bg-on-stage' : 'bg-transparent',
              ]"
            />
          </div>

          <p
            v-if="errorMessage !== null"
            role="alert"
            class="mt-3 rounded-full bg-danger-soft px-3 py-1 text-xs font-semibold text-danger"
          >
            {{ errorMessage }}
          </p>

          <div class="mt-9 grid grid-cols-3 gap-x-6 gap-y-3.5">
            <button
              v-for="n in ['1', '2', '3', '4', '5', '6', '7', '8', '9']"
              :key="n"
              type="button"
              :disabled="verifying"
              class="flex h-[70px] w-[70px] touch-manipulation items-center justify-center rounded-full border border-white/20 bg-white/14 text-[26px] font-medium text-on-stage transition hover:bg-white/22 active:scale-95 disabled:opacity-50"
              @click="pressDigit(n)"
            >
              {{ n }}
            </button>
            <div />
            <button
              type="button"
              :disabled="verifying"
              class="flex h-[70px] w-[70px] touch-manipulation items-center justify-center rounded-full border border-white/20 bg-white/14 text-[26px] font-medium text-on-stage transition hover:bg-white/22 active:scale-95 disabled:opacity-50"
              @click="pressDigit('0')"
            >
              0
            </button>
            <button
              type="button"
              aria-label="Delete digit"
              :disabled="verifying || digits.length === 0"
              class="flex h-[70px] w-[70px] touch-manipulation items-center justify-center rounded-full text-on-stage-muted transition hover:text-on-stage disabled:opacity-35"
              @click="pressBackspace"
            >
              <Delete class="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
        </template>

        <button
          v-else
          type="button"
          class="mt-7 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[14px] bg-on-stage px-6 text-base font-bold text-stage shadow-lg transition hover:opacity-95 active:scale-[0.99]"
          @click="emit('dismissBlur')"
        >
          <Eye class="h-4 w-4" aria-hidden="true" />
          Reveal
        </button>
      </div>
    </div>
  </Teleport>
</template>
