import { describe, expect, it } from "vitest";
import {
  BUILT_IN_THEME_DEFINITIONS,
  constantTimeEqualHex,
  contrastRatio,
  defaultThemePreferenceForSystem,
  deriveGuidedThemePalette,
  isValidHexColor,
  meetsWcagAA,
  normalizeHexColor,
  parseThemeMode,
  parseThemePreset,
  relativeLuminance,
  resolveBuiltInThemeDefinition,
  resolveThemeColorMeta,
  resolveThemeColorMetaFromDefinition,
  validateFourDigitPin,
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
    expect(resolveThemeColorMeta({ preset: "minimal", mode: "dark" })).toBe("#141413");
    expect(resolveThemeColorMeta({ preset: "minimal", mode: "light" })).toBe("#faf9f7");
    expect(resolveThemeColorMeta({ preset: "lottie", mode: "light" })).toBe("#f6efe6");
    expect(resolveThemeColorMeta({ preset: "lottie", mode: "dark" })).toBe("#1b1619");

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
    const expectedFontStyle: ThemeFontStyle = "serif";
    const expectedCardStyle: ThemeCardStyle = "porcelain";
    const expectedBackdropPattern: ThemeBackdropPattern = "fawn_spots";

    expect(lottieLight.fontStyle).toBe(expectedFontStyle);
    expect(lottieLight.cardStyle).toBe(expectedCardStyle);
    expect(lottieLight.backdropPattern).toBe(expectedBackdropPattern);
    expect(lottieLight.headerEmblem).toBe("antler_star");
    expect(resolveThemeColorMetaFromDefinition(lottieLight)).toBe("#f6efe6");

    expect(lottieDark.fontStyle).toBe(expectedFontStyle);
    expect(lottieDark.cardStyle).toBe(expectedCardStyle);
    expect(lottieDark.backdropPattern).toBe(expectedBackdropPattern);
    expect(lottieDark.headerEmblem).toBe("antler_star");
    expect(resolveThemeColorMetaFromDefinition(lottieDark)).toBe("#1b1619");

    expect(resolveBuiltInThemeDefinition({ preset: "minimal", mode: "dark" }).headerEmblem).toBe(
      "star",
    );
    expect(resolveBuiltInThemeDefinition({ preset: "warm", mode: "light" }).headerEmblem).toBe(
      "heart",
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
        expect(meetsWcagAA(def.tokens.accentInk, def.tokens.accent)).toBe(true);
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
});
