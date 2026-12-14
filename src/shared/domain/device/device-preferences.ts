import type { MemberSlot } from "../household/member-slot";
import { DomainError } from "../shared/errors";

export type ThemePreset = "warm" | "minimal" | "lottie";
export type ThemeMode = "dark" | "light";
export type ThemeFontStyle = "sans" | "serif" | "rounded";
export type ThemeCardStyle = "clean" | "porcelain" | "soft";
export type ThemeBackdropPattern = "none" | "fawn_spots" | "starlight";
export type ThemeHeaderEmblem = "star" | "antler_star" | "heart" | "leaf";
export type ThemeSurfaceMood = "crisp" | "warm_linen" | "parchment" | "velvet" | "midnight";
export type CustomThemeScope = "local" | "household";

export const MAX_CUSTOM_THEME_NAME_LENGTH = 40;
export const MAX_LOCAL_CUSTOM_THEMES = 50;

export interface CuratedAccentSwatch {
  readonly label: string;
  readonly hex: string;
}

export const CURATED_ACCENT_SWATCHES: readonly CuratedAccentSwatch[] = [
  { label: "Mineral Pine", hex: "#1c4e46" },
  { label: "Vermilion", hex: "#b23a1e" },
  { label: "Mulberry", hex: "#78314e" },
  { label: "Celadon", hex: "#7ecab9" },
  { label: "Terracotta", hex: "#eb9268" },
  { label: "Dusty Rose", hex: "#e29db9" },
  { label: "Botanical Sage", hex: "#355b39" },
  { label: "Ochre Ink", hex: "#8f5b12" },
];

export interface ThemePaletteTokens {
  readonly surface: string;
  readonly surfaceCard: string;
  readonly surfaceMuted: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly inkSubtle: string;
  readonly border: string;
  readonly accent: string;
  readonly accentInk: string;
  readonly accentSoft: string;
  readonly positive: string;
  readonly positiveSoft: string;
  readonly danger: string;
  readonly dangerSoft: string;
  readonly warning: string;
  readonly warningSoft: string;
  readonly warningBorder: string;
}

export interface ThemeDefinition {
  readonly mode: ThemeMode;
  readonly tokens: ThemePaletteTokens;
  readonly fontStyle: ThemeFontStyle;
  readonly cardStyle: ThemeCardStyle;
  readonly backdropPattern: ThemeBackdropPattern;
  readonly headerEmblem: ThemeHeaderEmblem;
}

export interface CustomThemePayload {
  readonly name: string;
  readonly definition: ThemeDefinition;
}

export interface SavedCustomTheme {
  readonly id: string;
  readonly scope: CustomThemeScope;
  readonly payload: CustomThemePayload;
  readonly createdBy: MemberSlot | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface ThemePreference {
  readonly preset: ThemePreset;
  readonly mode: ThemeMode;
}

export type ActiveThemeSelection =
  | {
      readonly kind: "builtin";
      readonly preset: ThemePreset;
      readonly mode: ThemeMode;
    }
  | {
      readonly kind: "custom";
      readonly themeId: string;
      readonly scope: CustomThemeScope;
    };

export const DEFAULT_THEME_PREFERENCE: ThemePreference = {
  preset: "minimal",
  mode: "dark",
};

export function defaultThemePreferenceForSystem(prefersDark: boolean): ThemePreference {
  return {
    preset: "minimal",
    mode: prefersDark ? "dark" : "light",
  };
}

export function defaultActiveThemeSelectionForSystem(prefersDark: boolean): ActiveThemeSelection {
  const pref = defaultThemePreferenceForSystem(prefersDark);
  return {
    kind: "builtin",
    preset: pref.preset,
    mode: pref.mode,
  };
}

export const BUILT_IN_THEME_DEFINITIONS: Readonly<
  Record<ThemePreset, Readonly<Record<ThemeMode, ThemeDefinition>>>
> = {
  minimal: {
    dark: {
      mode: "dark",
      fontStyle: "sans",
      cardStyle: "clean",
      backdropPattern: "none",
      headerEmblem: "star",
      tokens: {
        surface: "#131413",
        surfaceCard: "#1b1c1a",
        surfaceMuted: "#252724",
        ink: "#f2efe9",
        inkMuted: "#ccc7bd",
        inkSubtle: "#a39d92",
        border: "#353733",
        accent: "#7ecab9",
        accentInk: "#10221e",
        accentSoft: "#1c332e",
        positive: "#7fd6a7",
        positiveSoft: "#1a3326",
        danger: "#f08e84",
        dangerSoft: "#3d201e",
        warning: "#e9c46a",
        warningSoft: "#362c18",
        warningBorder: "#b39242",
      },
    },
    light: {
      mode: "light",
      fontStyle: "sans",
      cardStyle: "clean",
      backdropPattern: "none",
      headerEmblem: "star",
      tokens: {
        surface: "#f5f2eb",
        surfaceCard: "#fbf9f5",
        surfaceMuted: "#ebe6dc",
        ink: "#181715",
        inkMuted: "#4a463f",
        inkSubtle: "#615b52",
        border: "#d6cfc2",
        accent: "#1c4e46",
        accentInk: "#fbf9f5",
        accentSoft: "#e3eeeb",
        positive: "#1f5e42",
        positiveSoft: "#e1efe7",
        danger: "#a82c26",
        dangerSoft: "#f8e5e3",
        warning: "#7a4b0b",
        warningSoft: "#f7edd5",
        warningBorder: "#b88228",
      },
    },
  },
  warm: {
    dark: {
      mode: "dark",
      fontStyle: "rounded",
      cardStyle: "soft",
      backdropPattern: "starlight",
      headerEmblem: "heart",
      tokens: {
        surface: "#181311",
        surfaceCard: "#221b18",
        surfaceMuted: "#2e2521",
        ink: "#f6eee6",
        inkMuted: "#d6c6ba",
        inkSubtle: "#ae9c8f",
        border: "#423630",
        accent: "#eb9268",
        accentInk: "#261108",
        accentSoft: "#3e241a",
        positive: "#9cd48e",
        positiveSoft: "#21331e",
        danger: "#f29199",
        dangerSoft: "#401f24",
        warning: "#ecc268",
        warningSoft: "#3a2b17",
        warningBorder: "#b88e3b",
      },
    },
    light: {
      mode: "light",
      fontStyle: "rounded",
      cardStyle: "soft",
      backdropPattern: "starlight",
      headerEmblem: "heart",
      tokens: {
        surface: "#f8f1e6",
        surfaceCard: "#fdfaf4",
        surfaceMuted: "#efe5d5",
        ink: "#261a15",
        inkMuted: "#5a453b",
        inkSubtle: "#6e574c",
        border: "#dcccb9",
        accent: "#b23a1e",
        accentInk: "#fdfaf4",
        accentSoft: "#f7e4dc",
        positive: "#2f5e2c",
        positiveSoft: "#e5efe2",
        danger: "#9e2636",
        dangerSoft: "#f8e3e6",
        warning: "#78440a",
        warningSoft: "#f8ecd0",
        warningBorder: "#b57921",
      },
    },
  },
  lottie: {
    light: {
      mode: "light",
      fontStyle: "serif",
      cardStyle: "porcelain",
      backdropPattern: "fawn_spots",
      headerEmblem: "antler_star",
      tokens: {
        surface: "#f4ede5",
        surfaceCard: "#fcf9f5",
        surfaceMuted: "#eae0d6",
        ink: "#271c20",
        inkMuted: "#58444b",
        inkSubtle: "#6c555d",
        border: "#d6c7c2",
        accent: "#78314e",
        accentInk: "#fcf9f5",
        accentSoft: "#f2e3ea",
        positive: "#355b39",
        positiveSoft: "#e6efe5",
        danger: "#9c263b",
        dangerSoft: "#f8e3e7",
        warning: "#75450b",
        warningSoft: "#f7ecd2",
        warningBorder: "#b07b24",
      },
    },
    dark: {
      mode: "dark",
      fontStyle: "serif",
      cardStyle: "porcelain",
      backdropPattern: "fawn_spots",
      headerEmblem: "antler_star",
      tokens: {
        surface: "#161117",
        surfaceCard: "#211a23",
        surfaceMuted: "#2d2430",
        ink: "#f6efe8",
        inkMuted: "#d8c9d2",
        inkSubtle: "#b2a0ac",
        border: "#413445",
        accent: "#e29db9",
        accentInk: "#240d17",
        accentSoft: "#3b2432",
        positive: "#a3d4a5",
        positiveSoft: "#203322",
        danger: "#f394a1",
        dangerSoft: "#421e27",
        warning: "#edd082",
        warningSoft: "#392b19",
        warningBorder: "#ba9544",
      },
    },
  },
};

export function resolveBuiltInThemeDefinition(preference: ThemePreference): ThemeDefinition {
  return BUILT_IN_THEME_DEFINITIONS[preference.preset][preference.mode];
}

export function resolveThemeColorMetaFromDefinition(definition: ThemeDefinition): string {
  return definition.tokens.surface;
}

export function resolveThemeColorMeta(preference: ThemePreference): string {
  return resolveThemeColorMetaFromDefinition(resolveBuiltInThemeDefinition(preference));
}

export function parseThemePreset(raw: string): ThemePreset | null {
  if (raw === "warm" || raw === "minimal" || raw === "lottie") {
    return raw;
  }
  return null;
}

export function parseThemeMode(raw: string): ThemeMode | null {
  if (raw === "dark" || raw === "light") {
    return raw;
  }
  return null;
}

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const WCAG_AA_CONTRAST_RATIO = 4.5;

interface RgbChannels {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export function isValidHexColor(raw: string): boolean {
  return HEX_COLOR_PATTERN.test(raw.trim());
}

export function normalizeHexColor(raw: string): string {
  const trimmed = raw.trim();
  if (!HEX_COLOR_PATTERN.test(trimmed)) {
    throw new DomainError("INVALID_INPUT", "Color must be a 6-digit hex value like #9c5a3c.");
  }
  return trimmed.toLowerCase();
}

function hexToRgb(hex: string): RgbChannels {
  const normalized = normalizeHexColor(hex);
  const value = Number.parseInt(normalized.slice(1), 16);
  return {
    r: (value >> 16) & 0xff,
    g: (value >> 8) & 0xff,
    b: value & 0xff,
  };
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function rgbToHex(rgb: RgbChannels): string {
  const toHex = (channel: number): string => clampByte(channel).toString(16).padStart(2, "0");
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

function mixHexColors(baseHex: string, targetHex: string, targetWeight: number): string {
  const base = hexToRgb(baseHex);
  const target = hexToRgb(targetHex);
  const clamped = Math.max(0, Math.min(1, targetWeight));
  const baseWeight = 1 - clamped;
  return rgbToHex({
    r: base.r * baseWeight + target.r * clamped,
    g: base.g * baseWeight + target.g * clamped,
    b: base.b * baseWeight + target.b * clamped,
  });
}

function linearizeSrgbChannel(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  return (
    0.2126 * linearizeSrgbChannel(rgb.r) +
    0.7152 * linearizeSrgbChannel(rgb.g) +
    0.0722 * linearizeSrgbChannel(rgb.b)
  );
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function meetsWcagAA(foregroundHex: string, backgroundHex: string): boolean {
  return contrastRatio(foregroundHex, backgroundHex) >= WCAG_AA_CONTRAST_RATIO;
}

interface SurfaceMoodBase {
  readonly surface: string;
  readonly surfaceCard: string;
  readonly surfaceMuted: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly inkSubtle: string;
  readonly border: string;
}

const SURFACE_MOOD_BASES: Readonly<
  Record<ThemeSurfaceMood, Readonly<Record<ThemeMode, SurfaceMoodBase>>>
> = {
  crisp: {
    light: {
      surface: "#faf9f7",
      surfaceCard: "#ffffff",
      surfaceMuted: "#f2f0ec",
      ink: "#1c1917",
      inkMuted: "#57534e",
      inkSubtle: "#736c66",
      border: "#e5e3de",
    },
    dark: {
      surface: "#141413",
      surfaceCard: "#1c1b1a",
      surfaceMuted: "#262523",
      ink: "#f5f5f4",
      inkMuted: "#d6d3d1",
      inkSubtle: "#a8a29e",
      border: "#2e2d2a",
    },
  },
  warm_linen: {
    light: {
      surface: "#fbf6f0",
      surfaceCard: "#fffdf9",
      surfaceMuted: "#f2e8dd",
      ink: "#281e1a",
      inkMuted: "#59473f",
      inkSubtle: "#756056",
      border: "#e4d5c6",
    },
    dark: {
      surface: "#191514",
      surfaceCard: "#231e1c",
      surfaceMuted: "#2f2825",
      ink: "#f8f1ea",
      inkMuted: "#dacbc0",
      inkSubtle: "#b5a296",
      border: "#3f3530",
    },
  },
  parchment: {
    light: {
      surface: "#f6efe6",
      surfaceCard: "#fffcf7",
      surfaceMuted: "#ece2d4",
      ink: "#2f241f",
      inkMuted: "#5c4a40",
      inkSubtle: "#746054",
      border: "#dfd1bf",
    },
    dark: {
      surface: "#1c1714",
      surfaceCard: "#27201c",
      surfaceMuted: "#342b25",
      ink: "#f5ede4",
      inkMuted: "#d8c8ba",
      inkSubtle: "#b4a193",
      border: "#473b33",
    },
  },
  velvet: {
    light: {
      surface: "#f9f3f6",
      surfaceCard: "#fffbfd",
      surfaceMuted: "#efe4ea",
      ink: "#291b24",
      inkMuted: "#5b4150",
      inkSubtle: "#785a6c",
      border: "#e2ceda",
    },
    dark: {
      surface: "#1b1619",
      surfaceCard: "#261f23",
      surfaceMuted: "#332a2f",
      ink: "#f5ede4",
      inkMuted: "#d8c8ba",
      inkSubtle: "#b4a193",
      border: "#46393f",
    },
  },
  midnight: {
    light: {
      surface: "#f3f6fa",
      surfaceCard: "#ffffff",
      surfaceMuted: "#e5ecf4",
      ink: "#152030",
      inkMuted: "#415269",
      inkSubtle: "#576980",
      border: "#d1dce9",
    },
    dark: {
      surface: "#111622",
      surfaceCard: "#192030",
      surfaceMuted: "#232c40",
      ink: "#f0f4fa",
      inkMuted: "#c8d4e6",
      inkSubtle: "#9eb0c9",
      border: "#313e57",
    },
  },
};

interface SemanticPaletteTokens {
  readonly positive: string;
  readonly positiveSoft: string;
  readonly danger: string;
  readonly dangerSoft: string;
  readonly warning: string;
  readonly warningSoft: string;
  readonly warningBorder: string;
}

const SEMANTIC_TOKENS_BY_MODE: Readonly<Record<ThemeMode, SemanticPaletteTokens>> = {
  light: {
    positive: "#1d6f42",
    positiveSoft: "#dff2e6",
    danger: "#b4233c",
    dangerSoft: "#fde2e7",
    warning: "#9a5b13",
    warningSoft: "#fdf0d5",
    warningBorder: "#d99b38",
  },
  dark: {
    positive: "#6ee7a8",
    positiveSoft: "#163526",
    danger: "#fb7185",
    dangerSoft: "#3e1b24",
    warning: "#fbbf24",
    warningSoft: "#3c2b14",
    warningBorder: "#876022",
  },
};

function pickReadableAccentInk(accentHex: string): string {
  const lightCandidate = "#ffffff";
  const softDarkCandidate = "#141413";
  const lightRatio = contrastRatio(lightCandidate, accentHex);
  const softDarkRatio = contrastRatio(softDarkCandidate, accentHex);

  if (lightRatio >= softDarkRatio && lightRatio >= WCAG_AA_CONTRAST_RATIO) {
    return lightCandidate;
  }
  if (softDarkRatio > lightRatio && softDarkRatio >= WCAG_AA_CONTRAST_RATIO) {
    return softDarkCandidate;
  }
  const pureDarkCandidate = "#000000";
  return contrastRatio(pureDarkCandidate, accentHex) >= lightRatio
    ? pureDarkCandidate
    : lightCandidate;
}

export function deriveGuidedThemePalette(input: {
  readonly mode: ThemeMode;
  readonly accentHex: string;
  readonly surfaceMood: ThemeSurfaceMood;
}): ThemePaletteTokens {
  const accent = normalizeHexColor(input.accentHex);
  const base = SURFACE_MOOD_BASES[input.surfaceMood][input.mode];
  const semantics = SEMANTIC_TOKENS_BY_MODE[input.mode];

  return {
    surface: base.surface,
    surfaceCard: base.surfaceCard,
    surfaceMuted: base.surfaceMuted,
    ink: base.ink,
    inkMuted: base.inkMuted,
    inkSubtle: base.inkSubtle,
    border: mixHexColors(base.border, accent, input.mode === "light" ? 0.12 : 0.16),
    accent,
    accentInk: pickReadableAccentInk(accent),
    accentSoft: mixHexColors(base.surfaceCard, accent, input.mode === "light" ? 0.16 : 0.24),
    positive: semantics.positive,
    positiveSoft: semantics.positiveSoft,
    danger: semantics.danger,
    dangerSoft: semantics.dangerSoft,
    warning: semantics.warning,
    warningSoft: semantics.warningSoft,
    warningBorder: semantics.warningBorder,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseThemeFontStyle(raw: string): ThemeFontStyle | null {
  if (raw === "sans" || raw === "serif" || raw === "rounded") {
    return raw;
  }
  return null;
}

function parseThemeCardStyle(raw: string): ThemeCardStyle | null {
  if (raw === "clean" || raw === "porcelain" || raw === "soft") {
    return raw;
  }
  return null;
}

function parseThemeBackdropPattern(raw: string): ThemeBackdropPattern | null {
  if (raw === "none" || raw === "fawn_spots" || raw === "starlight") {
    return raw;
  }
  return null;
}

function parseThemeHeaderEmblem(raw: string): ThemeHeaderEmblem | null {
  if (raw === "star" || raw === "antler_star" || raw === "heart" || raw === "leaf") {
    return raw;
  }
  return null;
}

export function parseCustomThemeScope(raw: string): CustomThemeScope | null {
  if (raw === "local" || raw === "household") {
    return raw;
  }
  return null;
}

export function validateCustomThemeName(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_CUSTOM_THEME_NAME_LENGTH) {
    throw new DomainError(
      "INVALID_INPUT",
      `Theme name must be between 1 and ${MAX_CUSTOM_THEME_NAME_LENGTH} characters.`,
    );
  }
  return trimmed;
}

function validateThemePaletteTokens(tokens: ThemePaletteTokens): ThemePaletteTokens {
  return {
    surface: normalizeHexColor(tokens.surface),
    surfaceCard: normalizeHexColor(tokens.surfaceCard),
    surfaceMuted: normalizeHexColor(tokens.surfaceMuted),
    ink: normalizeHexColor(tokens.ink),
    inkMuted: normalizeHexColor(tokens.inkMuted),
    inkSubtle: normalizeHexColor(tokens.inkSubtle),
    border: normalizeHexColor(tokens.border),
    accent: normalizeHexColor(tokens.accent),
    accentInk: normalizeHexColor(tokens.accentInk),
    accentSoft: normalizeHexColor(tokens.accentSoft),
    positive: normalizeHexColor(tokens.positive),
    positiveSoft: normalizeHexColor(tokens.positiveSoft),
    danger: normalizeHexColor(tokens.danger),
    dangerSoft: normalizeHexColor(tokens.dangerSoft),
    warning: normalizeHexColor(tokens.warning),
    warningSoft: normalizeHexColor(tokens.warningSoft),
    warningBorder: normalizeHexColor(tokens.warningBorder),
  };
}

export function validateThemeDefinition(definition: ThemeDefinition): ThemeDefinition {
  const mode = parseThemeMode(definition.mode);
  const fontStyle = parseThemeFontStyle(definition.fontStyle);
  const cardStyle = parseThemeCardStyle(definition.cardStyle);
  const backdropPattern = parseThemeBackdropPattern(definition.backdropPattern);
  const headerEmblem = parseThemeHeaderEmblem(definition.headerEmblem);
  if (
    mode === null ||
    fontStyle === null ||
    cardStyle === null ||
    backdropPattern === null ||
    headerEmblem === null
  ) {
    throw new DomainError("INVALID_INPUT", "Theme definition has invalid style options.");
  }
  return {
    mode,
    fontStyle,
    cardStyle,
    backdropPattern,
    headerEmblem,
    tokens: validateThemePaletteTokens(definition.tokens),
  };
}

export function validateCustomThemePayload(payload: CustomThemePayload): CustomThemePayload {
  return {
    name: validateCustomThemeName(payload.name),
    definition: validateThemeDefinition(payload.definition),
  };
}

function readStringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

export function parseCustomThemePayload(raw: unknown): CustomThemePayload | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const name = readStringField(raw, "name");
  const rawDef = raw["definition"];
  if (name === null || !isPlainRecord(rawDef)) {
    return null;
  }
  const rawMode = readStringField(rawDef, "mode");
  const rawFont = readStringField(rawDef, "fontStyle");
  const rawCard = readStringField(rawDef, "cardStyle");
  const rawBackdrop = readStringField(rawDef, "backdropPattern");
  const rawEmblem = readStringField(rawDef, "headerEmblem");
  const rawTokens = rawDef["tokens"];
  if (
    rawMode === null ||
    rawFont === null ||
    rawCard === null ||
    rawBackdrop === null ||
    rawEmblem === null ||
    !isPlainRecord(rawTokens)
  ) {
    return null;
  }

  const mode = parseThemeMode(rawMode);
  const fontStyle = parseThemeFontStyle(rawFont);
  const cardStyle = parseThemeCardStyle(rawCard);
  const backdropPattern = parseThemeBackdropPattern(rawBackdrop);
  const headerEmblem = parseThemeHeaderEmblem(rawEmblem);
  if (
    mode === null ||
    fontStyle === null ||
    cardStyle === null ||
    backdropPattern === null ||
    headerEmblem === null
  ) {
    return null;
  }

  const surface = readStringField(rawTokens, "surface");
  const surfaceCard = readStringField(rawTokens, "surfaceCard");
  const surfaceMuted = readStringField(rawTokens, "surfaceMuted");
  const ink = readStringField(rawTokens, "ink");
  const inkMuted = readStringField(rawTokens, "inkMuted");
  const inkSubtle = readStringField(rawTokens, "inkSubtle");
  const border = readStringField(rawTokens, "border");
  const accent = readStringField(rawTokens, "accent");
  const accentInk = readStringField(rawTokens, "accentInk");
  const accentSoft = readStringField(rawTokens, "accentSoft");
  const positive = readStringField(rawTokens, "positive");
  const positiveSoft = readStringField(rawTokens, "positiveSoft");
  const danger = readStringField(rawTokens, "danger");
  const dangerSoft = readStringField(rawTokens, "dangerSoft");
  const warning = readStringField(rawTokens, "warning");
  const warningSoft = readStringField(rawTokens, "warningSoft");
  const warningBorder = readStringField(rawTokens, "warningBorder");
  if (
    surface === null ||
    surfaceCard === null ||
    surfaceMuted === null ||
    ink === null ||
    inkMuted === null ||
    inkSubtle === null ||
    border === null ||
    accent === null ||
    accentInk === null ||
    accentSoft === null ||
    positive === null ||
    positiveSoft === null ||
    danger === null ||
    dangerSoft === null ||
    warning === null ||
    warningSoft === null ||
    warningBorder === null
  ) {
    return null;
  }

  try {
    return validateCustomThemePayload({
      name,
      definition: {
        mode,
        fontStyle,
        cardStyle,
        backdropPattern,
        headerEmblem,
        tokens: {
          surface,
          surfaceCard,
          surfaceMuted,
          ink,
          inkMuted,
          inkSubtle,
          border,
          accent,
          accentInk,
          accentSoft,
          positive,
          positiveSoft,
          danger,
          dangerSoft,
          warning,
          warningSoft,
          warningBorder,
        },
      },
    });
  } catch (_error) {
    return null;
  }
}

export interface ResolvedActiveTheme {
  readonly selection: ActiveThemeSelection;
  readonly definition: ThemeDefinition;
  readonly fellBack: boolean;
}

export function resolveActiveTheme(input: {
  readonly selection: ActiveThemeSelection;
  readonly localThemes: readonly SavedCustomTheme[];
  readonly sharedThemes: readonly SavedCustomTheme[];
  readonly fallbackMode: ThemeMode;
}): ResolvedActiveTheme {
  if (input.selection.kind === "builtin") {
    return {
      selection: input.selection,
      definition: resolveBuiltInThemeDefinition({
        preset: input.selection.preset,
        mode: input.selection.mode,
      }),
      fellBack: false,
    };
  }

  const targetId = input.selection.themeId;
  const pool = input.selection.scope === "local" ? input.localThemes : input.sharedThemes;
  const match = pool.find((item) => item.id === targetId);
  if (match !== undefined) {
    return {
      selection: input.selection,
      definition: match.payload.definition,
      fellBack: false,
    };
  }

  const fallbackSelection: ActiveThemeSelection = {
    kind: "builtin",
    preset: "minimal",
    mode: input.fallbackMode,
  };
  return {
    selection: fallbackSelection,
    definition: resolveBuiltInThemeDefinition({
      preset: fallbackSelection.preset,
      mode: fallbackSelection.mode,
    }),
    fellBack: true,
  };
}

export function themePreferenceFromSelection(
  selection: ActiveThemeSelection,
  resolved: ThemeDefinition,
): ThemePreference {
  if (selection.kind === "builtin") {
    return { preset: selection.preset, mode: selection.mode };
  }
  return { preset: "minimal", mode: resolved.mode };
}

export interface PrivacyLockConfig {
  readonly pinEnabled: boolean;
  readonly pinSaltHex: string | null;
  readonly pinHashHex: string | null;
  readonly blurOnBackground: boolean;
}

export const DEFAULT_PRIVACY_LOCK_CONFIG: PrivacyLockConfig = {
  pinEnabled: false,
  pinSaltHex: null,
  pinHashHex: null,
  blurOnBackground: false,
};

const FOUR_DIGIT_PIN_PATTERN = /^\d{4}$/;

export function validateFourDigitPin(rawPin: string): string {
  const trimmed = rawPin.trim();
  if (!FOUR_DIGIT_PIN_PATTERN.test(trimmed)) {
    throw new DomainError("INVALID_INPUT", "PIN must be exactly 4 digits.");
  }
  return trimmed;
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
