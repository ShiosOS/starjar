<script setup lang="ts">
import { Copy, Moon, Palette, Pencil, Plus, Smartphone, Sun, Trash2, Users } from "@lucide/vue";
import { computed, ref } from "vue";
import {
  resolveBuiltInThemeDefinition,
  type ActiveThemeSelection,
  type CustomThemeScope,
  type SavedCustomTheme,
  type ThemeHeaderEmblem,
  type ThemeMode,
  type ThemePreference,
  type ThemePreset,
} from "../../../shared/domain/device/device-preferences";
import HeaderEmblem from "./HeaderEmblem.vue";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  theme: ThemePreference;
  activeThemeSelection: ActiveThemeSelection;
  localCustomThemes: readonly SavedCustomTheme[];
  sharedCustomThemes: readonly SavedCustomTheme[];
  busy: boolean;
  offline: boolean;
}>();

const emit = defineEmits<{
  updateTheme: [preference: ThemePreference];
  selectCustomTheme: [payload: { scope: CustomThemeScope; themeId: string }];
  openNewTheme: [];
  openEditTheme: [theme: SavedCustomTheme];
  openRemixTheme: [theme: SavedCustomTheme];
  deleteCustomTheme: [payload: { scope: CustomThemeScope; themeId: string }];
}>();

const confirmingDeleteKey = ref<string | null>(null);

function themeKey(item: SavedCustomTheme): string {
  return `${item.scope}:${item.id}`;
}

function confirmDelete(item: SavedCustomTheme): void {
  confirmingDeleteKey.value = null;
  emit("deleteCustomTheme", { scope: item.scope, themeId: item.id });
}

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

const allCustomThemes = computed<readonly SavedCustomTheme[]>(() => [
  ...props.sharedCustomThemes,
  ...props.localCustomThemes,
]);

function isBuiltInPresetActive(preset: ThemePreset): boolean {
  return (
    props.activeThemeSelection.kind === "builtin" && props.activeThemeSelection.preset === preset
  );
}

function isBuiltInModeActive(mode: ThemeMode): boolean {
  return props.activeThemeSelection.kind === "builtin" && props.activeThemeSelection.mode === mode;
}

function isCustomThemeActive(item: SavedCustomTheme): boolean {
  return (
    props.activeThemeSelection.kind === "custom" &&
    props.activeThemeSelection.scope === item.scope &&
    props.activeThemeSelection.themeId === item.id
  );
}

function themeSwatches(item: SavedCustomTheme): readonly [string, string, string] {
  const { tokens } = item.payload.definition;
  return [tokens.surface, tokens.surfaceCard, tokens.accent];
}

function selectPreset(preset: ThemePreset): void {
  emit("updateTheme", { ...props.theme, preset });
}

function selectMode(mode: ThemeMode): void {
  emit("updateTheme", { ...props.theme, mode });
}

function isHouseholdActionDisabled(item: SavedCustomTheme): boolean {
  return props.busy || (item.scope === "household" && props.offline);
}
</script>

<template>
  <AppCard class="space-y-4">
    <div class="flex items-center gap-2">
      <Palette class="h-4 w-4 text-accent" />
      <h3 class="text-sm font-semibold text-ink">Appearance</h3>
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
          :aria-pressed="isBuiltInPresetActive(option.preset)"
          :class="[
            'flex flex-col items-center justify-center gap-2 rounded-2xl border px-2.5 py-2.5 text-xs font-semibold transition-colors',
            isBuiltInPresetActive(option.preset)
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
          :aria-pressed="isBuiltInModeActive('dark')"
          :class="[
            'flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition-colors',
            isBuiltInModeActive('dark')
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
          :aria-pressed="isBuiltInModeActive('light')"
          :class="[
            'flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition-colors',
            isBuiltInModeActive('light')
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

    <div data-testid="custom-themes-section" class="space-y-2.5 border-t border-border pt-3.5">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-medium text-ink">Custom Themes</p>
        <AppButton
          variant="secondary"
          size="sm"
          data-testid="new-theme-button"
          :disabled="busy"
          @click="emit('openNewTheme')"
        >
          <Plus class="mr-1 h-3.5 w-3.5" />
          New Theme
        </AppButton>
      </div>

      <p v-if="allCustomThemes.length === 0" class="text-xs leading-relaxed text-ink-subtle">
        Create your own colors, font, and style for this device or share with your household.
      </p>

      <ul v-else class="space-y-2">
        <li
          v-for="item in allCustomThemes"
          :key="themeKey(item)"
          data-testid="custom-theme-item"
          :class="[
            'flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 transition-colors',
            isCustomThemeActive(item)
              ? 'border-accent bg-accent-soft ring-1 ring-accent'
              : 'border-border bg-surface',
          ]"
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            :aria-pressed="isCustomThemeActive(item)"
            @click="emit('selectCustomTheme', { scope: item.scope, themeId: item.id })"
          >
            <span class="flex shrink-0 items-center gap-1" aria-hidden="true">
              <span
                v-for="(swatchColor, index) in themeSwatches(item)"
                :key="index"
                class="h-3 w-3 rounded-full border border-border"
                :style="{ backgroundColor: swatchColor }"
              />
            </span>
            <span class="min-w-0 flex-1 space-y-0.5">
              <span class="flex items-center gap-1.5">
                <HeaderEmblem
                  :emblem="item.payload.definition.headerEmblem"
                  class="h-3.5 w-3.5 shrink-0 text-accent"
                />
                <span class="truncate text-xs font-semibold text-ink">
                  {{ item.payload.name }}
                </span>
              </span>
              <span
                class="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-medium text-ink-muted"
              >
                <Users v-if="item.scope === 'household'" class="h-2.5 w-2.5" />
                <Smartphone v-else class="h-2.5 w-2.5" />
                {{ item.scope === "household" ? "Household" : "This Device" }}
              </span>
            </span>
          </button>

          <div class="flex shrink-0 items-center gap-1">
            <template v-if="confirmingDeleteKey === themeKey(item)">
              <AppButton
                variant="danger"
                size="sm"
                :disabled="isHouseholdActionDisabled(item)"
                @click="confirmDelete(item)"
              >
                Delete
              </AppButton>
              <AppButton variant="ghost" size="sm" @click="confirmingDeleteKey = null">
                Cancel
              </AppButton>
            </template>
            <template v-else>
              <button
                type="button"
                :aria-label="`Edit ${item.payload.name}`"
                :disabled="isHouseholdActionDisabled(item)"
                class="flex h-8 w-8 items-center justify-center rounded-xl text-ink-subtle transition hover:bg-surface-muted hover:text-ink disabled:opacity-40"
                @click="emit('openEditTheme', item)"
              >
                <Pencil class="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                :aria-label="`Remix ${item.payload.name}`"
                :disabled="busy"
                class="flex h-8 w-8 items-center justify-center rounded-xl text-ink-subtle transition hover:bg-surface-muted hover:text-ink disabled:opacity-40"
                @click="emit('openRemixTheme', item)"
              >
                <Copy class="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                :aria-label="`Delete ${item.payload.name}`"
                :disabled="isHouseholdActionDisabled(item)"
                class="flex h-8 w-8 items-center justify-center rounded-xl text-ink-subtle transition hover:bg-danger-soft hover:text-danger disabled:opacity-40"
                @click="confirmingDeleteKey = themeKey(item)"
              >
                <Trash2 class="h-3.5 w-3.5" />
              </button>
            </template>
          </div>
        </li>
      </ul>
    </div>
  </AppCard>
</template>
