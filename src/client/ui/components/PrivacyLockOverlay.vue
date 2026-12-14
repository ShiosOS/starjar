<script setup lang="ts">
import { Delete, Eye, Lock } from "@lucide/vue";
import { onMounted, onUnmounted, ref } from "vue";
import AppButton from "./ui/AppButton.vue";

const props = defineProps<{
  pinRequired: boolean;
  verifying: boolean;
  errorMessage: string | null;
}>();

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
      class="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-surface/85 px-6 safe-top safe-bottom backdrop-blur-2xl"
    >
      <div
        class="w-full max-w-xs space-y-6 rounded-lg border border-border bg-surface-card p-6 text-center shadow-md"
      >
        <div class="space-y-2">
          <div
            class="mx-auto flex h-12 w-12 items-center justify-center rounded-md border border-border bg-accent-soft text-accent"
          >
            <Lock class="h-5 w-5" />
          </div>
          <h2 class="text-base font-semibold text-ink">Starjar locked</h2>
          <p class="text-xs text-ink-subtle">
            {{
              pinRequired
                ? "Enter your 4-digit PIN to unlock."
                : "Screen hidden while Starjar was in the background."
            }}
          </p>
        </div>

        <template v-if="pinRequired">
          <div class="flex justify-center gap-3" aria-label="PIN progress">
            <span
              v-for="idx in 4"
              :key="idx"
              :class="[
                'h-3.5 w-3.5 rounded-full border transition-colors',
                digits.length >= idx ? 'border-accent bg-accent' : 'border-border bg-surface',
              ]"
            />
          </div>

          <p v-if="errorMessage !== null" role="alert" class="text-xs font-medium text-danger">
            {{ errorMessage }}
          </p>

          <div class="grid grid-cols-3 gap-2.5">
            <button
              v-for="n in ['1', '2', '3', '4', '5', '6', '7', '8', '9']"
              :key="n"
              type="button"
              :disabled="verifying"
              class="flex h-13 items-center justify-center rounded-md border border-border bg-surface text-lg font-semibold text-ink transition-colors hover:bg-surface-muted active:scale-95"
              @click="pressDigit(n)"
            >
              {{ n }}
            </button>
            <div />
            <button
              type="button"
              :disabled="verifying"
              class="flex h-13 items-center justify-center rounded-md border border-border bg-surface text-lg font-semibold text-ink transition-colors hover:bg-surface-muted active:scale-95"
              @click="pressDigit('0')"
            >
              0
            </button>
            <button
              type="button"
              aria-label="Delete digit"
              :disabled="verifying || digits.length === 0"
              class="flex h-13 items-center justify-center rounded-md border border-border bg-surface text-ink-muted transition-colors hover:bg-surface-muted disabled:opacity-40"
              @click="pressBackspace"
            >
              <Delete class="h-5 w-5" />
            </button>
          </div>
        </template>

        <AppButton v-else block @click="emit('dismissBlur')">
          <Eye class="mr-2 h-4 w-4" />
          Reveal
        </AppButton>
      </div>
    </div>
  </Teleport>
</template>
