<script setup lang="ts">
import { Moon, Palette, Sun } from "@lucide/vue";
import { computed } from "vue";
import {
  resolveBuiltInThemeDefinition,
  type ThemeHeaderEmblem,
  type ThemeMode,
  type ThemePreference,
  type ThemePreset,
} from "../../../shared/domain/device/device-preferences";
import HeaderEmblem from "./HeaderEmblem.vue";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  theme: ThemePreference;
}>();

const emit = defineEmits<{
  updateTheme: [preference: ThemePreference];
}>();

interface PresetOption {
  readonly preset: ThemePreset;
  readonly label: string;
  readonly emblem: ThemeHeaderEmblem;
  readonly swatches: readonly [string, string, string];
}

const PRESET_METADATA: readonly { readonly preset: ThemePreset; readonly label: string }[] = [
  { preset: "minimal", label: "Minimal" },
  { preset: "warm", label: "Warm" },
  { preset: "lottie", label: "Lottie" },
];

const presetOptions = computed<readonly PresetOption[]>(() =>
  PRESET_METADATA.map(({ preset, label }) => {
    const definition = resolveBuiltInThemeDefinition({ preset, mode: props.theme.mode });
    return {
      preset,
      label,
      emblem: definition.headerEmblem,
      swatches: [
        definition.tokens.surface,
        definition.tokens.surfaceCard,
        definition.tokens.accent,
      ],
    };
  }),
);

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
      <div class="grid grid-cols-3 gap-2">
        <button
          v-for="option in presetOptions"
          :key="option.preset"
          type="button"
          :aria-pressed="theme.preset === option.preset"
          :class="[
            'flex flex-col items-center justify-center gap-2 rounded-2xl border px-2.5 py-2.5 text-xs font-semibold transition-colors',
            theme.preset === option.preset
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-border bg-surface text-ink-muted hover:text-ink',
          ]"
          @click="selectPreset(option.preset)"
        >
          <span class="flex items-center gap-1" aria-hidden="true">
            <span
              v-for="(swatchColor, index) in option.swatches"
              :key="index"
              class="h-3 w-3 rounded-full border border-border"
              :style="{ backgroundColor: swatchColor }"
            />
          </span>
          <span class="flex items-center gap-1">
            <HeaderEmblem :emblem="option.emblem" class="h-3.5 w-3.5 shrink-0" />
            <span>{{ option.label }}</span>
          </span>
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
