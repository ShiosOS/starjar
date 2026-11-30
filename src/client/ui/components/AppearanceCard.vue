<script setup lang="ts">
import { Moon, Palette, Sparkles, Sun } from "@lucide/vue";
import type {
  ThemeMode,
  ThemePreference,
  ThemePreset,
} from "../../../shared/domain/device/device-preferences";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  theme: ThemePreference;
}>();

const emit = defineEmits<{
  updateTheme: [preference: ThemePreference];
}>();

function selectPreset(preset: ThemePreset): void {
  emit("updateTheme", { ...props.theme, preset });
}

function selectMode(mode: ThemeMode): void {
  emit("updateTheme", { ...props.theme, mode });
}
</script>

<template>
  <AppCard class="space-y-3">
    <div class="flex items-center gap-2">
      <Palette class="h-4 w-4 text-accent" />
      <h2 class="text-sm font-semibold text-ink">Appearance</h2>
    </div>
    <p class="text-xs leading-relaxed text-ink-subtle">
      Saved per device and synced with your mobile browser bar color.
    </p>

    <div class="space-y-2">
      <p class="text-xs font-medium text-ink">Theme Preset</p>
      <div class="grid grid-cols-2 gap-2">
        <button
          type="button"
          :aria-pressed="theme.preset === 'warm'"
          :class="[
            'flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition-colors',
            theme.preset === 'warm'
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-border bg-surface text-ink-muted hover:text-ink',
          ]"
          @click="selectPreset('warm')"
        >
          <Sparkles class="h-3.5 w-3.5" />
          Warm Playful
        </button>
        <button
          type="button"
          :aria-pressed="theme.preset === 'minimal'"
          :class="[
            'flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition-colors',
            theme.preset === 'minimal'
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-border bg-surface text-ink-muted hover:text-ink',
          ]"
          @click="selectPreset('minimal')"
        >
          Minimal Neutral
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <p class="text-xs font-medium text-ink">Color Mode</p>
      <div class="grid grid-cols-2 gap-2">
        <button
          type="button"
          :aria-pressed="theme.mode === 'dark'"
          :class="[
            'flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition-colors',
            theme.mode === 'dark'
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-border bg-surface text-ink-muted hover:text-ink',
          ]"
          @click="selectMode('dark')"
        >
          <Moon class="h-3.5 w-3.5" />
          Dark
        </button>
        <button
          type="button"
          :aria-pressed="theme.mode === 'light'"
          :class="[
            'flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition-colors',
            theme.mode === 'light'
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-border bg-surface text-ink-muted hover:text-ink',
          ]"
          @click="selectMode('light')"
        >
          <Sun class="h-3.5 w-3.5" />
          Light
        </button>
      </div>
    </div>
  </AppCard>
</template>
