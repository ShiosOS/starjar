<script setup lang="ts">
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Moon,
  Smartphone,
  Sun,
  Trash2,
  Users,
} from "@lucide/vue";
import { computed, ref } from "vue";
import {
  CURATED_ACCENT_SWATCHES,
  MAX_CUSTOM_THEME_NAME_LENGTH,
  contrastRatio,
  deriveGuidedThemePalette,
  isValidHexColor,
  normalizeHexColor,
  resolveBuiltInThemeDefinition,
  type CustomThemeScope,
  type SavedCustomTheme,
  type ThemeBackdropPattern,
  type ThemeCardStyle,
  type ThemeDefinition,
  type ThemeFontStyle,
  type ThemeHeaderEmblem,
  type ThemeMode,
  type ThemePaletteTokens,
  type ThemePreset,
  type ThemeSurfaceMood,
} from "../../../shared/domain/device/device-preferences";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import type { SaveCustomThemeInput } from "../../application/ports";
import HeaderEmblem from "./HeaderEmblem.vue";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  editingTheme: SavedCustomTheme | null;
  remixingTheme: SavedCustomTheme | null;
  initialMode: ThemeMode;
  profile: HouseholdProfile;
  busy: boolean;
  offline: boolean;
  readOnly?: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  save: [input: SaveCustomThemeInput];
  delete: [payload: { scope: CustomThemeScope; themeId: string }];
}>();

type EditableTokenKey =
  | "surface"
  | "surfaceCard"
  | "surfaceMuted"
  | "ink"
  | "inkMuted"
  | "inkSubtle"
  | "border"
  | "accent"
  | "accentInk"
  | "accentSoft"
  | "positive"
  | "danger"
  | "warning";

const ADVANCED_TOKEN_FIELDS: readonly {
  readonly key: EditableTokenKey;
  readonly label: string;
}[] = [
  { key: "surface", label: "Background" },
  { key: "surfaceCard", label: "Card surface" },
  { key: "surfaceMuted", label: "Muted surface" },
  { key: "ink", label: "Primary text" },
  { key: "inkMuted", label: "Secondary text" },
  { key: "inkSubtle", label: "Subtle text" },
  { key: "border", label: "Border" },
  { key: "accent", label: "Accent" },
  { key: "accentInk", label: "Accent text" },
  { key: "accentSoft", label: "Soft accent" },
  { key: "positive", label: "Positive" },
  { key: "danger", label: "Danger" },
  { key: "warning", label: "Warning" },
];

const START_PRESETS: readonly { readonly preset: ThemePreset; readonly label: string }[] = [
  { preset: "minimal", label: "Minimal" },
  { preset: "warm", label: "Warm" },
  { preset: "lottie", label: "Lottie" },
];

const SURFACE_MOOD_OPTIONS: readonly {
  readonly mood: ThemeSurfaceMood;
  readonly label: string;
}[] = [
  { mood: "crisp", label: "Crisp" },
  { mood: "warm_linen", label: "Warm linen" },
  { mood: "parchment", label: "Parchment" },
  { mood: "velvet", label: "Velvet" },
  { mood: "midnight", label: "Midnight" },
];

const FONT_STYLE_OPTIONS: readonly { readonly style: ThemeFontStyle; readonly label: string }[] = [
  { style: "sans", label: "Clean sans" },
  { style: "serif", label: "Storybook serif" },
  { style: "rounded", label: "Soft rounded" },
];

const CARD_STYLE_OPTIONS: readonly { readonly style: ThemeCardStyle; readonly label: string }[] = [
  { style: "clean", label: "Clean" },
  { style: "porcelain", label: "Framed" },
  { style: "soft", label: "Soft" },
];

const BACKDROP_OPTIONS: readonly {
  readonly pattern: ThemeBackdropPattern;
  readonly label: string;
}[] = [
  { pattern: "none", label: "Dot grid" },
  { pattern: "starlight", label: "Pantry linen" },
  { pattern: "fawn_spots", label: "Fawn spots" },
];

const EMBLEM_OPTIONS: readonly { readonly emblem: ThemeHeaderEmblem; readonly label: string }[] = [
  { emblem: "star", label: "Star" },
  { emblem: "antler_star", label: "Spotted deer" },
  { emblem: "heart", label: "Heart" },
  { emblem: "leaf", label: "Leaf" },
];

function cloneDefinition(source: ThemeDefinition): ThemeDefinition {
  return {
    mode: source.mode,
    fontStyle: source.fontStyle,
    cardStyle: source.cardStyle,
    backdropPattern: source.backdropPattern,
    headerEmblem: source.headerEmblem,
    tokens: { ...source.tokens },
  };
}

function buildHexInputMap(tokens: ThemePaletteTokens): Record<EditableTokenKey, string> {
  return {
    surface: tokens.surface,
    surfaceCard: tokens.surfaceCard,
    surfaceMuted: tokens.surfaceMuted,
    ink: tokens.ink,
    inkMuted: tokens.inkMuted,
    inkSubtle: tokens.inkSubtle,
    border: tokens.border,
    accent: tokens.accent,
    accentInk: tokens.accentInk,
    accentSoft: tokens.accentSoft,
    positive: tokens.positive,
    danger: tokens.danger,
    warning: tokens.warning,
  };
}

const seedTheme = props.editingTheme ?? props.remixingTheme;
const initialDefinition: ThemeDefinition =
  seedTheme !== null
    ? cloneDefinition(seedTheme.payload.definition)
    : cloneDefinition(
        resolveBuiltInThemeDefinition({ preset: "minimal", mode: props.initialMode }),
      );

const initialName =
  props.editingTheme !== null
    ? props.editingTheme.payload.name
    : props.remixingTheme !== null
      ? `${props.remixingTheme.payload.name} Copy`.slice(0, MAX_CUSTOM_THEME_NAME_LENGTH)
      : "";

const name = ref<string>(initialName);
const definition = ref<ThemeDefinition>(initialDefinition);
const tokenHexInputs = ref<Record<EditableTokenKey, string>>(
  buildHexInputMap(initialDefinition.tokens),
);
const surfaceMood = ref<ThemeSurfaceMood>("crisp");
const scope = ref<CustomThemeScope>(
  props.editingTheme !== null ? props.editingTheme.scope : "local",
);
const showAdvanced = ref<boolean>(false);

const sheetTitle = computed<string>(() => {
  if (props.editingTheme !== null) {
    return "Edit custom theme";
  }
  if (props.remixingTheme !== null) {
    return "Remix custom theme";
  }
  return "New custom theme";
});

const hasInvalidHexInput = computed<boolean>(() =>
  ADVANCED_TOKEN_FIELDS.some(({ key }) => !isValidHexColor(tokenHexInputs.value[key])),
);

const contrastSummary = computed<{
  readonly passes: boolean;
  readonly detail: string;
}>(() => {
  const { ink, surfaceCard, accentInk, accent } = definition.value.tokens;
  const textRatio = contrastRatio(ink, surfaceCard);
  const buttonRatio = contrastRatio(accentInk, accent);
  const lowest = Math.min(textRatio, buttonRatio);
  const passes = textRatio >= 4.5 && buttonRatio >= 4.5;
  const detail = passes
    ? `${lowest.toFixed(1)}:1 AA`
    : textRatio < buttonRatio
      ? `Text contrast ${textRatio.toFixed(1)}:1, minimum 4.5:1 for AA`
      : `Button contrast ${buttonRatio.toFixed(1)}:1, minimum 4.5:1 for AA`;
  return { passes, detail };
});

const previewHeadingFont = computed<string>(() => {
  switch (definition.value.fontStyle) {
    case "serif":
      return '"Fraunces", "Iowan Old Style", Georgia, serif';
    case "rounded":
      return '"Quicksand", ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
    case "sans":
      return "inherit";
  }
});

const previewBackdropStyle = computed<Record<string, string>>(() => {
  const tokens = definition.value.tokens;
  const base: Record<string, string> = {
    "--surface": tokens.surface,
    "--surface-card": tokens.surfaceCard,
    "--surface-muted": tokens.surfaceMuted,
    "--ink": tokens.ink,
    "--ink-muted": tokens.inkMuted,
    "--ink-subtle": tokens.inkSubtle,
    "--border": tokens.border,
    "--accent": tokens.accent,
    "--accent-ink": tokens.accentInk,
    "--accent-soft": tokens.accentSoft,
    "--positive": tokens.positive,
    "--danger": tokens.danger,
    "--warning": tokens.warning,
    backgroundColor: tokens.surface,
    borderColor: tokens.border,
    color: tokens.ink,
  };
  if (definition.value.backdropPattern === "fawn_spots") {
    base["backgroundImage"] =
      "radial-gradient(ellipse 68% 48% at 86% 10%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 72%), radial-gradient(ellipse 6px 4px at 22px 18px, color-mix(in srgb, var(--warning) 24%, transparent) 98%, transparent 100%), radial-gradient(ellipse 4px 2.8px at 36px 26px, color-mix(in srgb, var(--accent) 18%, transparent) 98%, transparent 100%)";
    base["backgroundSize"] = "100% 100%, 64px 52px, 64px 52px";
  } else if (definition.value.backdropPattern === "starlight") {
    base["backgroundImage"] =
      "radial-gradient(ellipse 68% 48% at 14% 10%, color-mix(in srgb, var(--accent) 14%, transparent), transparent 72%), repeating-linear-gradient(0deg, transparent, transparent 13px, color-mix(in srgb, var(--border) 48%, transparent) 13px, color-mix(in srgb, var(--border) 48%, transparent) 14px), repeating-linear-gradient(90deg, transparent, transparent 13px, color-mix(in srgb, var(--border) 48%, transparent) 13px, color-mix(in srgb, var(--border) 48%, transparent) 14px)";
  } else {
    base["backgroundImage"] =
      "radial-gradient(ellipse 68% 48% at 86% 10%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 72%), radial-gradient(circle 1px at 9px 9px, color-mix(in srgb, var(--border) 72%, transparent) 98%, transparent 100%)";
    base["backgroundSize"] = "100% 100%, 18px 18px";
  }
  return base;
});

const previewCardStyle = computed<Record<string, string>>(() => {
  const tokens = definition.value.tokens;
  const base: Record<string, string> = {
    backgroundColor: tokens.surfaceCard,
    borderColor: tokens.border,
    color: tokens.ink,
  };
  if (definition.value.cardStyle === "porcelain") {
    base["boxShadow"] = "inset 0 0 0 1px color-mix(in srgb, var(--border) 32%, transparent)";
  } else if (definition.value.cardStyle === "soft") {
    base["borderRadius"] = "10px";
  }
  return base;
});

const householdUnavailable = computed<boolean>(() => props.offline || props.readOnly);

const canSubmit = computed<boolean>(
  () =>
    !props.busy &&
    name.value.trim().length > 0 &&
    !hasInvalidHexInput.value &&
    !(scope.value === "household" && householdUnavailable.value),
);

function syncTokens(tokens: ThemePaletteTokens): void {
  definition.value = {
    ...definition.value,
    tokens: { ...tokens },
  };
  tokenHexInputs.value = buildHexInputMap(tokens);
}

function applyStartPreset(preset: ThemePreset): void {
  const next = cloneDefinition(
    resolveBuiltInThemeDefinition({ preset, mode: definition.value.mode }),
  );
  definition.value = next;
  tokenHexInputs.value = buildHexInputMap(next.tokens);
}

function selectMode(mode: ThemeMode): void {
  const nextTokens = deriveGuidedThemePalette({
    mode,
    accentHex: definition.value.tokens.accent,
    surfaceMood: surfaceMood.value,
  });
  definition.value = {
    ...definition.value,
    mode,
    tokens: nextTokens,
  };
  tokenHexInputs.value = buildHexInputMap(nextTokens);
}

function applyGuidedAccent(accentHex: string): void {
  if (!isValidHexColor(accentHex)) {
    return;
  }
  const nextTokens = deriveGuidedThemePalette({
    mode: definition.value.mode,
    accentHex: normalizeHexColor(accentHex),
    surfaceMood: surfaceMood.value,
  });
  syncTokens(nextTokens);
}

function handleAccentPickerInput(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    applyGuidedAccent(target.value);
  }
}

function selectSurfaceMood(mood: ThemeSurfaceMood): void {
  surfaceMood.value = mood;
  const nextTokens = deriveGuidedThemePalette({
    mode: definition.value.mode,
    accentHex: definition.value.tokens.accent,
    surfaceMood: mood,
  });
  syncTokens(nextTokens);
}

function selectFontStyle(fontStyle: ThemeFontStyle): void {
  definition.value = { ...definition.value, fontStyle };
}

function selectCardStyle(cardStyle: ThemeCardStyle): void {
  definition.value = { ...definition.value, cardStyle };
}

function selectBackdropPattern(backdropPattern: ThemeBackdropPattern): void {
  definition.value = { ...definition.value, backdropPattern };
}

function selectHeaderEmblem(headerEmblem: ThemeHeaderEmblem): void {
  definition.value = { ...definition.value, headerEmblem };
}

function updateSingleToken(key: EditableTokenKey, rawValue: string): void {
  tokenHexInputs.value = {
    ...tokenHexInputs.value,
    [key]: rawValue,
  };
  if (isValidHexColor(rawValue)) {
    const normalized = normalizeHexColor(rawValue);
    definition.value = {
      ...definition.value,
      tokens: {
        ...definition.value.tokens,
        [key]: normalized,
      },
    };
  }
}

function handleTokenInput(key: EditableTokenKey, event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    updateSingleToken(key, target.value);
  }
}

function submitForm(): void {
  if (!canSubmit.value) {
    return;
  }
  emit("save", {
    id: props.editingTheme?.id ?? null,
    scope: scope.value,
    ...(props.editingTheme !== null ? { previousScope: props.editingTheme.scope } : {}),
    payload: {
      name: name.value,
      definition: cloneDefinition(definition.value),
    },
  });
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="sheetTitle"
    description="Customize colors, font, and style with a live preview."
    @update:open="emit('update:open', $event)"
  >
    <form class="space-y-4" @submit.prevent="submitForm">
      <div
        data-testid="theme-live-preview"
        class="rounded-lg border p-3.5 transition-colors"
        :style="previewBackdropStyle"
      >
        <div class="rounded-md border p-3.5 transition-colors" :style="previewCardStyle">
          <div class="flex items-center justify-between gap-2">
            <div class="flex min-w-0 flex-1 items-center gap-2">
              <span
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md"
                :style="{
                  backgroundColor: definition.tokens.accentSoft,
                  color: definition.tokens.warning,
                }"
              >
                <HeaderEmblem :emblem="definition.headerEmblem" class="h-4 w-4" />
              </span>
              <div class="min-w-0 flex-1">
                <p
                  class="truncate text-sm font-semibold"
                  :style="{ color: definition.tokens.ink, fontFamily: previewHeadingFont }"
                >
                  {{ name.trim().length > 0 ? name.trim() : "Starjar" }}
                </p>
                <p class="text-[11px]" :style="{ color: definition.tokens.inkSubtle }">
                  Live preview
                </p>
              </div>
            </div>
            <span
              class="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums"
              :style="{
                backgroundColor: definition.tokens.surfaceMuted,
                color: definition.tokens.ink,
              }"
            >
              {{ profile.currencyEmoji }} 120
            </span>
          </div>

          <div class="mt-3 flex items-center justify-between gap-2">
            <span
              class="rounded-xl px-3 py-1.5 text-xs font-semibold"
              :style="{
                backgroundColor: definition.tokens.accent,
                color: definition.tokens.accentInk,
              }"
            >
              Award bonus
            </span>
            <span
              class="rounded-full px-2 py-0.5 text-[11px] font-medium"
              :style="{
                backgroundColor: definition.tokens.positiveSoft,
                color: definition.tokens.positive,
              }"
            >
              +15 {{ profile.currencyName }}
            </span>
          </div>
        </div>
      </div>

      <AppInput
        id="theme-name"
        v-model="name"
        label="Theme name"
        placeholder="Cozy Cabin"
        :maxlength="MAX_CUSTOM_THEME_NAME_LENGTH"
        :disabled="busy"
        required
      />

      <div class="space-y-2">
        <p class="text-xs font-medium text-ink">Start from</p>
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="item in START_PRESETS"
            :key="item.preset"
            type="button"
            :disabled="busy"
            class="rounded-md border border-border bg-surface px-2.5 py-2 text-xs font-semibold text-ink-muted transition hover:border-accent hover:text-ink disabled:opacity-50"
            @click="applyStartPreset(item.preset)"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <div class="space-y-2">
        <p class="text-xs font-medium text-ink">Color mode</p>
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            :aria-pressed="definition.mode === 'light'"
            :disabled="busy"
            :class="[
              'flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold transition-colors',
              definition.mode === 'light'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-border bg-surface text-ink-muted hover:text-ink',
            ]"
            @click="selectMode('light')"
          >
            <Sun class="h-3.5 w-3.5" />
            Light
          </button>
          <button
            type="button"
            :aria-pressed="definition.mode === 'dark'"
            :disabled="busy"
            :class="[
              'flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold transition-colors',
              definition.mode === 'dark'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-border bg-surface text-ink-muted hover:text-ink',
            ]"
            @click="selectMode('dark')"
          >
            <Moon class="h-3.5 w-3.5" />
            Dark
          </button>
        </div>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-medium text-ink">Accent color</p>
          <label
            for="theme-accent-picker"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-surface px-2.5 py-1 font-mono text-xs text-ink-muted"
          >
            <input
              id="theme-accent-picker"
              type="color"
              :value="definition.tokens.accent"
              :disabled="busy"
              aria-label="Pick accent color"
              class="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
              @input="handleAccentPickerInput"
            />
            <span>{{ definition.tokens.accent }}</span>
          </label>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button
            v-for="swatch in CURATED_ACCENT_SWATCHES"
            :key="swatch.hex"
            type="button"
            :aria-label="swatch.label"
            :aria-pressed="definition.tokens.accent === swatch.hex"
            :disabled="busy"
            :class="[
              'h-7 w-7 rounded-full border-2 transition-transform hover:scale-105',
              definition.tokens.accent === swatch.hex
                ? 'border-ink ring-2 ring-accent'
                : 'border-border',
            ]"
            :style="{ backgroundColor: swatch.hex }"
            @click="applyGuidedAccent(swatch.hex)"
          />
        </div>
      </div>

      <div class="space-y-2">
        <p class="text-xs font-medium text-ink">Surface mood</p>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="option in SURFACE_MOOD_OPTIONS"
            :key="option.mood"
            type="button"
            :aria-pressed="surfaceMood === option.mood"
            :disabled="busy"
            :class="[
              'rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors',
              surfaceMood === option.mood
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-border bg-surface text-ink-muted hover:text-ink',
            ]"
            @click="selectSurfaceMood(option.mood)"
          >
            {{ option.label }}
          </button>
        </div>
      </div>

      <div class="space-y-3 rounded-md border border-border bg-surface p-3">
        <div class="space-y-1.5">
          <p class="text-xs font-medium text-ink">Font</p>
          <div class="grid grid-cols-3 gap-1.5">
            <button
              v-for="option in FONT_STYLE_OPTIONS"
              :key="option.style"
              type="button"
              :aria-pressed="definition.fontStyle === option.style"
              :disabled="busy"
              :class="[
                'rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors',
                definition.fontStyle === option.style
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border bg-surface-card text-ink-muted hover:text-ink',
              ]"
              @click="selectFontStyle(option.style)"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="space-y-1.5">
          <p class="text-xs font-medium text-ink">Card frame</p>
          <div class="grid grid-cols-3 gap-1.5">
            <button
              v-for="option in CARD_STYLE_OPTIONS"
              :key="option.style"
              type="button"
              :aria-pressed="definition.cardStyle === option.style"
              :disabled="busy"
              :class="[
                'rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors',
                definition.cardStyle === option.style
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border bg-surface-card text-ink-muted hover:text-ink',
              ]"
              @click="selectCardStyle(option.style)"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="space-y-1.5">
          <p class="text-xs font-medium text-ink">Backdrop pattern</p>
          <div class="grid grid-cols-3 gap-1.5">
            <button
              v-for="option in BACKDROP_OPTIONS"
              :key="option.pattern"
              type="button"
              :aria-pressed="definition.backdropPattern === option.pattern"
              :disabled="busy"
              :class="[
                'rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors',
                definition.backdropPattern === option.pattern
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border bg-surface-card text-ink-muted hover:text-ink',
              ]"
              @click="selectBackdropPattern(option.pattern)"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="space-y-1.5">
          <p class="text-xs font-medium text-ink">Header emblem</p>
          <div class="grid grid-cols-2 gap-1.5">
            <button
              v-for="option in EMBLEM_OPTIONS"
              :key="option.emblem"
              type="button"
              :aria-pressed="definition.headerEmblem === option.emblem"
              :disabled="busy"
              :class="[
                'flex items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors',
                definition.headerEmblem === option.emblem
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border bg-surface-card text-ink-muted hover:text-ink',
              ]"
              @click="selectHeaderEmblem(option.emblem)"
            >
              <HeaderEmblem :emblem="option.emblem" class="h-3.5 w-3.5 shrink-0" />
              <span>{{ option.label }}</span>
            </button>
          </div>
        </div>
      </div>

      <div class="space-y-2">
        <p class="text-xs font-medium text-ink">Save to</p>
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="theme-scope-local"
            :aria-pressed="scope === 'local'"
            :disabled="busy"
            :class="[
              'flex items-center justify-center gap-1.5 rounded-md border px-3 py-2.5 text-xs font-semibold transition-colors',
              scope === 'local'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-border bg-surface text-ink-muted hover:text-ink',
            ]"
            @click="scope = 'local'"
          >
            <Smartphone class="h-3.5 w-3.5" />
            This device
          </button>
          <button
            type="button"
            data-testid="theme-scope-household"
            :aria-pressed="scope === 'household'"
            :disabled="busy || householdUnavailable"
            :class="[
              'flex items-center justify-center gap-1.5 rounded-md border px-3 py-2.5 text-xs font-semibold transition-colors disabled:opacity-40',
              scope === 'household'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-border bg-surface text-ink-muted hover:text-ink',
            ]"
            @click="scope = 'household'"
          >
            <Users class="h-3.5 w-3.5" />
            Household
          </button>
        </div>
        <p v-if="offline" class="text-[11px] text-ink-subtle">
          Reconnect to share a theme with your household.
        </p>
        <p v-else-if="readOnly === true" class="text-[11px] text-ink-subtle">
          This Jar is archived. You can still save themes on this device.
        </p>
      </div>

      <div class="rounded-md border border-border bg-surface">
        <button
          type="button"
          data-testid="advanced-tokens-toggle"
          :aria-expanded="showAdvanced"
          class="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-ink"
          @click="showAdvanced = !showAdvanced"
        >
          <span>Advanced color tokens</span>
          <ChevronUp v-if="showAdvanced" class="h-4 w-4 text-ink-subtle" />
          <ChevronDown v-else class="h-4 w-4 text-ink-subtle" />
        </button>

        <div v-if="showAdvanced" class="space-y-3 border-t border-border px-3.5 py-3">
          <div
            v-if="!contrastSummary.passes"
            data-testid="contrast-warning-badge"
            role="status"
            class="flex items-center gap-2 rounded-xl border border-warning-border bg-warning-soft px-3 py-2 text-xs text-warning"
          >
            <AlertTriangle class="h-4 w-4 shrink-0" />
            <span>{{ contrastSummary.detail }}</span>
          </div>
          <div
            v-else
            class="flex items-center gap-2 rounded-xl border border-positive/30 bg-positive-soft px-3 py-2 text-xs text-positive"
          >
            <CheckCircle2 class="h-4 w-4 shrink-0" />
            <span>Readable contrast · {{ contrastSummary.detail }}</span>
          </div>

          <div class="space-y-2">
            <div
              v-for="field in ADVANCED_TOKEN_FIELDS"
              :key="field.key"
              class="flex items-center justify-between gap-2"
            >
              <label :for="`token-${field.key}`" class="text-xs font-medium text-ink-muted">
                {{ field.label }}
              </label>
              <div class="flex items-center gap-2">
                <input
                  type="color"
                  :value="definition.tokens[field.key]"
                  :disabled="busy"
                  :aria-label="`${field.label} color picker`"
                  class="h-7 w-7 cursor-pointer rounded-lg border border-border bg-transparent p-0.5"
                  @input="handleTokenInput(field.key, $event)"
                />
                <input
                  :id="`token-${field.key}`"
                  type="text"
                  maxlength="7"
                  :value="tokenHexInputs[field.key]"
                  :disabled="busy"
                  :class="[
                    'w-24 rounded-xl border bg-surface-card px-2.5 py-1.5 font-mono text-base text-ink outline-none focus:border-accent sm:text-xs',
                    isValidHexColor(tokenHexInputs[field.key])
                      ? 'border-border'
                      : 'border-danger text-danger',
                  ]"
                  @input="handleTokenInput(field.key, $event)"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <p v-if="hasInvalidHexInput" role="alert" class="text-xs text-danger">
        Enter a 6-digit hex color for every token.
      </p>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <div class="space-y-2">
        <AppButton
          type="submit"
          variant="primary"
          block
          data-testid="save-theme-button"
          :disabled="!canSubmit"
        >
          {{ busy ? "Saving..." : editingTheme !== null ? "Save changes" : "Save theme" }}
        </AppButton>
        <AppButton
          v-if="editingTheme !== null"
          type="button"
          variant="ghost"
          size="sm"
          block
          :disabled="busy || (editingTheme.scope === 'household' && householdUnavailable)"
          @click="emit('delete', { scope: editingTheme.scope, themeId: editingTheme.id })"
        >
          <Trash2 class="mr-1.5 h-3.5 w-3.5 text-danger" />
          <span class="text-danger">Delete theme</span>
        </AppButton>
      </div>
    </form>
  </AppSheet>
</template>
