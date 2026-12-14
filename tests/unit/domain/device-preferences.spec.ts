import { describe, expect, it } from "vitest";
import {
  BUILT_IN_THEME_DEFINITIONS,
  CURATED_ACCENT_SWATCHES,
  constantTimeEqualHex,
  contrastRatio,
  defaultActiveThemeSelectionForSystem,
  defaultThemePreferenceForSystem,
  deriveGuidedThemePalette,
  isValidHexColor,
  meetsWcagAA,
  normalizeHexColor,
  parseCustomThemePayload,
  parseCustomThemeScope,
  parseThemeMode,
  parseThemePreset,
  relativeLuminance,
  resolveActiveTheme,
  resolveBuiltInThemeDefinition,
  resolveThemeColorMeta,
  resolveThemeColorMetaFromDefinition,
  themePreferenceFromSelection,
  validateCustomThemeName,
  validateCustomThemePayload,
  validateFourDigitPin,
  validateThemeDefinition,
  type SavedCustomTheme,
  type ThemeBackdropPattern,
  type ThemeCardStyle,
  type ThemeFontStyle,
  type ThemeMode,
  type ThemePaletteTokens,
  type ThemePreset,
  type ThemeSurfaceMood,
} from "../../../src/shared/domain/device/device-preferences";

function paletteTokenValues(tokens: ThemePaletteTokens): readonly string[] {
  return [
    tokens.surface,
    tokens.surfaceCard,
    tokens.surfaceMuted,
    tokens.ink,
    tokens.inkMuted,
    tokens.inkSubtle,
    tokens.border,
    tokens.accent,
    tokens.accentInk,
    tokens.accentSoft,
    tokens.positive,
    tokens.positiveSoft,
    tokens.danger,
    tokens.dangerSoft,
    tokens.warning,
    tokens.warningSoft,
    tokens.warningBorder,
  ];
}

describe("Device preferences domain rules", () => {
  it("resolves distinct surface theme-color meta hex values for all 6 built-in theme combinations", () => {
    expect(defaultThemePreferenceForSystem(true)).toEqual({ preset: "minimal", mode: "dark" });
    expect(defaultThemePreferenceForSystem(false)).toEqual({ preset: "minimal", mode: "light" });
    expect(resolveThemeColorMeta({ preset: "minimal", mode: "dark" })).toBe("#0c1322");
    expect(resolveThemeColorMeta({ preset: "minimal", mode: "light" })).toBe("#f7f8fc");
    expect(resolveThemeColorMeta({ preset: "warm", mode: "light" })).toBe("#fff5ea");
    expect(resolveThemeColorMeta({ preset: "warm", mode: "dark" })).toBe("#1c1110");
    expect(resolveThemeColorMeta({ preset: "lottie", mode: "light" })).toBe("#f5eee6");
    expect(resolveThemeColorMeta({ preset: "lottie", mode: "dark" })).toBe("#18111c");

    const presets: readonly ThemePreset[] = ["minimal", "warm", "lottie"];
    const modes: readonly ThemeMode[] = ["dark", "light"];
    const colors = new Set(
      presets.flatMap((preset) => modes.map((mode) => resolveThemeColorMeta({ preset, mode }))),
    );
    expect(colors.size).toBe(6);

    expect(parseThemePreset("warm")).toBe("warm");
    expect(parseThemePreset("minimal")).toBe("minimal");
    expect(parseThemePreset("lottie")).toBe("lottie");
    expect(parseThemePreset("invalid")).toBeNull();
    expect(parseThemeMode("light")).toBe("light");
    expect(parseThemeMode("dark")).toBe("dark");
    expect(parseThemeMode("sepia")).toBeNull();
  });

  it("defines modular style tokens and WCAG AA contrast across all built-in themes", () => {
    const lottieLight = resolveBuiltInThemeDefinition({ preset: "lottie", mode: "light" });
    const lottieDark = resolveBuiltInThemeDefinition({ preset: "lottie", mode: "dark" });
    const warmLight = resolveBuiltInThemeDefinition({ preset: "warm", mode: "light" });
    const expectedFontStyle: ThemeFontStyle = "serif";
    const expectedCardStyle: ThemeCardStyle = "porcelain";
    const expectedBackdropPattern: ThemeBackdropPattern = "fawn_spots";

    expect(lottieLight.fontStyle).toBe(expectedFontStyle);
    expect(lottieLight.cardStyle).toBe(expectedCardStyle);
    expect(lottieLight.backdropPattern).toBe(expectedBackdropPattern);
    expect(lottieLight.headerEmblem).toBe("antler_star");
    expect(resolveThemeColorMetaFromDefinition(lottieLight)).toBe("#f5eee6");

    expect(lottieDark.fontStyle).toBe(expectedFontStyle);
    expect(lottieDark.cardStyle).toBe(expectedCardStyle);
    expect(lottieDark.backdropPattern).toBe(expectedBackdropPattern);
    expect(lottieDark.headerEmblem).toBe("antler_star");
    expect(resolveThemeColorMetaFromDefinition(lottieDark)).toBe("#18111c");

    expect(warmLight.fontStyle).toBe("rounded");
    expect(warmLight.cardStyle).toBe("soft");
    expect(warmLight.backdropPattern).toBe("starlight");
    expect(warmLight.headerEmblem).toBe("heart");

    expect(resolveBuiltInThemeDefinition({ preset: "minimal", mode: "dark" }).headerEmblem).toBe(
      "star",
    );

    const presets: readonly ThemePreset[] = ["minimal", "warm", "lottie"];
    const modes: readonly ThemeMode[] = ["dark", "light"];
    for (const preset of presets) {
      for (const mode of modes) {
        const def = BUILT_IN_THEME_DEFINITIONS[preset][mode];
        expect(def.mode).toBe(mode);
        expect(meetsWcagAA(def.tokens.ink, def.tokens.surface)).toBe(true);
        expect(meetsWcagAA(def.tokens.ink, def.tokens.surfaceCard)).toBe(true);
        expect(meetsWcagAA(def.tokens.inkMuted, def.tokens.surfaceCard)).toBe(true);
        expect(meetsWcagAA(def.tokens.inkSubtle, def.tokens.surfaceCard)).toBe(true);
        expect(meetsWcagAA(def.tokens.accentInk, def.tokens.accent)).toBe(true);
        expect(meetsWcagAA(def.tokens.accent, def.tokens.surfaceCard)).toBe(true);
        expect(meetsWcagAA(def.tokens.positive, def.tokens.positiveSoft)).toBe(true);
        expect(meetsWcagAA(def.tokens.danger, def.tokens.dangerSoft)).toBe(true);
        expect(meetsWcagAA(def.tokens.warning, def.tokens.warningSoft)).toBe(true);
        for (const value of paletteTokenValues(def.tokens)) {
          expect(isValidHexColor(value)).toBe(true);
        }
      }
    }
  });

  it("validates hex colors and computes deterministic WCAG 2.1 luminance and contrast", () => {
    expect(isValidHexColor("#9C5A3C")).toBe(true);
    expect(isValidHexColor(" #fffcf7 ")).toBe(true);
    expect(isValidHexColor("#fff")).toBe(false);
    expect(isValidHexColor("9c5a3c")).toBe(false);
    expect(isValidHexColor("#zzzzzz")).toBe(false);

    expect(normalizeHexColor(" #9C5A3C ")).toBe("#9c5a3c");
    expect(() => normalizeHexColor("bad")).toThrow(/6-digit hex/);

    expect(relativeLuminance("#000000")).toBeCloseTo(0, 6);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 6);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#9c5a3c", "#9c5a3c")).toBeCloseTo(1, 5);
    expect(meetsWcagAA("#2f241f", "#f6efe6")).toBe(true);
    expect(meetsWcagAA("#d9a06c", "#fffcf7")).toBe(false);
  });

  it("derives valid high-contrast guided palettes across all surface moods, modes, and accents", () => {
    const moods: readonly ThemeSurfaceMood[] = [
      "crisp",
      "warm_linen",
      "parchment",
      "velvet",
      "midnight",
    ];
    const modes: readonly ThemeMode[] = ["light", "dark"];
    const accents = ["#9c5a3c", "#d9a06c", "#0f766e", "#767676", "#787878", "#f4d35e", "#1e3a8a"];

    for (const surfaceMood of moods) {
      for (const mode of modes) {
        for (const accentHex of accents) {
          const palette = deriveGuidedThemePalette({ mode, accentHex, surfaceMood });
          expect(palette.accent).toBe(accentHex.toLowerCase());
          for (const tokenValue of paletteTokenValues(palette)) {
            expect(isValidHexColor(tokenValue)).toBe(true);
          }
          expect(meetsWcagAA(palette.ink, palette.surface)).toBe(true);
          expect(meetsWcagAA(palette.ink, palette.surfaceCard)).toBe(true);
          expect(meetsWcagAA(palette.inkMuted, palette.surfaceCard)).toBe(true);
          expect(meetsWcagAA(palette.inkSubtle, palette.surfaceCard)).toBe(true);
          expect(meetsWcagAA(palette.inkSubtle, palette.surfaceMuted)).toBe(true);
          expect(meetsWcagAA(palette.accentInk, palette.accent)).toBe(true);
        }
      }
    }

    expect(() =>
      deriveGuidedThemePalette({ mode: "light", accentHex: "not-hex", surfaceMood: "crisp" }),
    ).toThrow(/6-digit hex/);
  });

  it("enforces strictly 4-digit numeric PINs and constant-time hex comparison", () => {
    expect(validateFourDigitPin(" 2468 ")).toBe("2468");
    expect(() => validateFourDigitPin("123")).toThrow(/4 digits/);
    expect(() => validateFourDigitPin("12345")).toThrow(/4 digits/);
    expect(() => validateFourDigitPin("abcd")).toThrow(/4 digits/);

    expect(constantTimeEqualHex("deadbeef", "deadbeef")).toBe(true);
    expect(constantTimeEqualHex("deadbeef", "deadbeee")).toBe(false);
    expect(constantTimeEqualHex("", "")).toBe(false);
  });

  it("validates custom theme names, definitions, payloads, curated swatches, and unknown inputs", () => {
    for (const swatch of CURATED_ACCENT_SWATCHES) {
      expect(isValidHexColor(swatch.hex)).toBe(true);
      expect(swatch.label.length).toBeGreaterThan(0);
    }

    expect(parseCustomThemeScope("local")).toBe("local");
    expect(parseCustomThemeScope("household")).toBe("household");
    expect(parseCustomThemeScope("other")).toBeNull();
    expect(defaultActiveThemeSelectionForSystem(true)).toEqual({
      kind: "builtin",
      preset: "minimal",
      mode: "dark",
    });

    expect(validateCustomThemeName("  Cozy Cabin  ")).toBe("Cozy Cabin");
    expect(() => validateCustomThemeName("   ")).toThrow(/between 1 and 40/);
    expect(() => validateCustomThemeName("a".repeat(41))).toThrow(/between 1 and 40/);

    const baseDef = resolveBuiltInThemeDefinition({ preset: "lottie", mode: "light" });
    const upperTokens: ThemePaletteTokens = {
      ...baseDef.tokens,
      accent: "#9C5A3C",
    };
    const validatedDef = validateThemeDefinition({ ...baseDef, tokens: upperTokens });
    expect(validatedDef.tokens.accent).toBe("#9c5a3c");

    const validatedPayload = validateCustomThemePayload({
      name: "  Cabin  ",
      definition: { ...baseDef, tokens: upperTokens },
    });
    expect(validatedPayload.name).toBe("Cabin");
    expect(validatedPayload.definition.tokens.accent).toBe("#9c5a3c");

    expect(parseCustomThemePayload(validatedPayload)).toEqual(validatedPayload);
    expect(parseCustomThemePayload(null)).toBeNull();
    expect(parseCustomThemePayload({ name: "No Def" })).toBeNull();
    expect(
      parseCustomThemePayload({
        name: "Bad Mode",
        definition: { ...baseDef, mode: "sepia" },
      }),
    ).toBeNull();
    expect(
      parseCustomThemePayload({
        name: "Bad Hex",
        definition: { ...baseDef, tokens: { ...baseDef.tokens, accent: "nope" } },
      }),
    ).toBeNull();
    expect(
      parseCustomThemePayload({
        name: "Missing Token",
        definition: { ...baseDef, tokens: { surface: "#ffffff" } },
      }),
    ).toBeNull();
  });

  it("resolves built-in, local, and shared custom themes and falls back cleanly when deleted", () => {
    const localDef = resolveBuiltInThemeDefinition({ preset: "lottie", mode: "light" });
    const sharedDef = resolveBuiltInThemeDefinition({ preset: "warm", mode: "dark" });

    const localTheme: SavedCustomTheme = {
      id: "local-1",
      scope: "local",
      payload: { name: "My Cabin", definition: localDef },
      createdBy: null,
      createdAt: 1000,
      updatedAt: 1000,
    };
    const sharedTheme: SavedCustomTheme = {
      id: "shared-1",
      scope: "household",
      payload: { name: "Shared Velvet", definition: sharedDef },
      createdBy: "member_b",
      createdAt: 2000,
      updatedAt: 2000,
    };

    const resolvedBuiltIn = resolveActiveTheme({
      selection: { kind: "builtin", preset: "lottie", mode: "light" },
      localThemes: [localTheme],
      sharedThemes: [sharedTheme],
      fallbackMode: "dark",
    });
    expect(resolvedBuiltIn.fellBack).toBe(false);
    expect(resolvedBuiltIn.definition).toEqual(localDef);
    expect(
      themePreferenceFromSelection(resolvedBuiltIn.selection, resolvedBuiltIn.definition),
    ).toEqual({ preset: "lottie", mode: "light" });

    const resolvedLocal = resolveActiveTheme({
      selection: { kind: "custom", scope: "local", themeId: "local-1" },
      localThemes: [localTheme],
      sharedThemes: [sharedTheme],
      fallbackMode: "dark",
    });
    expect(resolvedLocal.fellBack).toBe(false);
    expect(resolvedLocal.definition).toEqual(localDef);
    expect(themePreferenceFromSelection(resolvedLocal.selection, resolvedLocal.definition)).toEqual(
      {
        preset: "minimal",
        mode: "light",
      },
    );

    const resolvedShared = resolveActiveTheme({
      selection: { kind: "custom", scope: "household", themeId: "shared-1" },
      localThemes: [localTheme],
      sharedThemes: [sharedTheme],
      fallbackMode: "light",
    });
    expect(resolvedShared.fellBack).toBe(false);
    expect(resolvedShared.definition).toEqual(sharedDef);

    const deletedFallback = resolveActiveTheme({
      selection: { kind: "custom", scope: "household", themeId: "deleted-id" },
      localThemes: [localTheme],
      sharedThemes: [sharedTheme],
      fallbackMode: "light",
    });
    expect(deletedFallback.fellBack).toBe(true);
    expect(deletedFallback.selection).toEqual({
      kind: "builtin",
      preset: "minimal",
      mode: "light",
    });
    expect(deletedFallback.definition).toEqual(
      resolveBuiltInThemeDefinition({ preset: "minimal", mode: "light" }),
    );
  });
});
