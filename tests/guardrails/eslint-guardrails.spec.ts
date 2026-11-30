import { resolve } from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const rootDir = resolve(import.meta.dirname, "../..");
const eslint = new ESLint({ cwd: rootDir });

const DOMAIN_FILE = "src/shared/domain/shared/health.ts";
const SERVER_FILE = "src/server/use-cases/household.ts";
const CLIENT_APP_FILE = "src/client/application/app-controller.ts";
const CLIENT_UI_FILE = "src/client/ui/shell/App.vue";

async function lintSnippet(relativeFilePath: string, code: string) {
  const results = await eslint.lintText(code, {
    filePath: resolve(rootDir, relativeFilePath),
  });
  const messages = results[0]?.messages ?? [];
  expect(messages.every((m) => m.fatal !== true)).toBe(true);
  return messages;
}

describe("Deterministic Runtime-Split, Domain & Anti-Slop Guardrails", () => {
  beforeAll(async () => {
    await lintSnippet(DOMAIN_FILE, "export const warmed = true;\n");
  }, 30_000);

  it("rejects external package imports and ambient clock/randomness inside src/shared/domain", async () => {
    const extImport = await lintSnippet(
      DOMAIN_FILE,
      'import { ref } from "vue";\nexport const count = ref(0);\n',
    );
    expect(extImport.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);

    const dateNow = await lintSnippet(
      DOMAIN_FILE,
      "export function now(): number { return Date.now(); }\n",
    );
    expect(dateNow.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const mathRandom = await lintSnippet(
      DOMAIN_FILE,
      "export function pick(): number { return Math.random(); }\n",
    );
    expect(mathRandom.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const ambientCrypto = await lintSnippet(
      DOMAIN_FILE,
      "export function id(): string { return crypto.randomUUID(); }\n",
    );
    expect(ambientCrypto.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);
  });

  it("enforces runtime boundaries: domain, server, client-application, and client-ui cannot cross-import", async () => {
    const domainToServer = await lintSnippet(
      DOMAIN_FILE,
      'import type { HouseholdDurableObject } from "../../../server/cloudflare/worker";\nexport type Bad = HouseholdDurableObject;\n',
    );
    expect(domainToServer.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);

    const serverToClient = await lintSnippet(
      SERVER_FILE,
      'import type { AppController } from "../../client/application/app-controller";\nexport type Bad = AppController;\n',
    );
    expect(serverToClient.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);

    const uiToAdapters = await lintSnippet(
      CLIENT_UI_FILE,
      '<script setup lang="ts">\nimport { createHttpApiClient } from "../../adapters/http-api-client";\nexport const client = createHttpApiClient();\n</script>\n<template><div /></template>\n',
    );
    expect(uiToAdapters.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);

    const controllerVueImport = await lintSnippet(
      CLIENT_APP_FILE,
      'import { ref } from "vue";\nexport const bad = ref(0);\n',
    );
    expect(controllerVueImport.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
  }, 15_000);

  it("rejects imperative timers and raw I/O globals outside dedicated adapters", async () => {
    const timerInUi = await lintSnippet(
      CLIENT_UI_FILE,
      '<script setup lang="ts">\nfunction kick(): void {\n  window.setTimeout(() => undefined, 50);\n}\nkick();\n</script>\n<template><div /></template>\n',
    );
    expect(timerInUi.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const fetchInController = await lintSnippet(
      CLIENT_APP_FILE,
      'export async function load(): Promise<Response> { return fetch("/api/me"); }\n',
    );
    expect(fetchInController.some((m) => m.ruleId === "no-restricted-globals")).toBe(true);

    const storageInUi = await lintSnippet(
      CLIENT_UI_FILE,
      '<script setup lang="ts">\nexport const x = localStorage.getItem("k");\n</script>\n<template><div>{{ x }}</div></template>\n',
    );
    expect(storageInUi.some((m) => m.ruleId === "no-restricted-globals")).toBe(true);
  });

  it("rejects watch/watchEffect, v-html, and hardcoded Tailwind palette/hex colors in Vue UI", async () => {
    const watchMessages = await lintSnippet(
      CLIENT_UI_FILE,
      '<script setup lang="ts">\nimport { ref, watch } from "vue";\nconst x = ref(0);\nwatch(x, () => undefined);\n</script>\n<template><div>{{ x }}</div></template>\n',
    );
    expect(watchMessages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);

    const vHtmlMessages = await lintSnippet(
      CLIENT_UI_FILE,
      '<script setup lang="ts">\nconst content = "<b>hi</b>";\n</script>\n<template><div v-html="content" /></template>\n',
    );
    expect(vHtmlMessages.some((m) => m.ruleId === "vue/no-v-html")).toBe(true);

    const hardcodedPalette = await lintSnippet(
      CLIENT_UI_FILE,
      '<script setup lang="ts">\n</script>\n<template><div class="bg-slate-900 text-emerald-400">Bad</div></template>\n',
    );
    expect(
      hardcodedPalette.some((m) => m.ruleId === "our-points/no-hardcoded-tailwind-colors"),
    ).toBe(true);

    const arbitraryHex = await lintSnippet(
      CLIENT_UI_FILE,
      '<script setup lang="ts">\n</script>\n<template><div class="bg-[#123456]">Bad</div></template>\n',
    );
    expect(arbitraryHex.some((m) => m.ruleId === "our-points/no-hardcoded-tailwind-colors")).toBe(
      true,
    );
  });

  it("rejects bare catch, empty catch, slop comments, any, @ts-ignore, eslint-disable, and console.log", async () => {
    const bareCatch = await lintSnippet(
      CLIENT_APP_FILE,
      "export function safe(fn: () => void): void {\n  try {\n    fn();\n  } catch {\n    return;\n  }\n}\n",
    );
    expect(bareCatch.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const emptyCatch = await lintSnippet(
      CLIENT_APP_FILE,
      "export function safe(fn: () => void): void {\n  try {\n    fn();\n  } catch (_error) {}\n}\n",
    );
    expect(emptyCatch.some((m) => m.ruleId === "no-empty")).toBe(true);

    const noopCatchReturn = await lintSnippet(
      CLIENT_APP_FILE,
      "export function safe(fn: () => void): void {\n  try {\n    fn();\n  } catch (_error) {\n    return;\n  }\n}\n",
    );
    expect(noopCatchReturn.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const slopComment = await lintSnippet(
      CLIENT_APP_FILE,
      "// workaround for now\nexport const x = 1;\n",
    );
    expect(slopComment.some((m) => m.ruleId === "no-warning-comments")).toBe(true);

    const anyMessages = await lintSnippet(
      DOMAIN_FILE,
      "export function bad(x: any): unknown { return x; }\n",
    );
    expect(anyMessages.some((m) => m.ruleId === "@typescript-eslint/no-explicit-any")).toBe(true);

    const tsIgnoreMessages = await lintSnippet(
      DOMAIN_FILE,
      "// @ts-ignore\nexport const value = 1;\n",
    );
    expect(tsIgnoreMessages.some((m) => m.ruleId === "@typescript-eslint/ban-ts-comment")).toBe(
      true,
    );

    const disableMessages = await lintSnippet(
      DOMAIN_FILE,
      "// eslint-disable-next-line no-console\nexport const value = 1;\n",
    );
    expect(
      disableMessages.some((m) => m.ruleId === "@eslint-community/eslint-comments/no-use"),
    ).toBe(true);

    const consoleMessages = await lintSnippet(
      DOMAIN_FILE,
      'export function log(): void { console.log("hi"); }\n',
    );
    expect(consoleMessages.some((m) => m.ruleId === "no-console")).toBe(true);
  });

  it("rejects unsafe type assertions, floating promises, and non-exhaustive switches", async () => {
    const assertionMessages = await lintSnippet(
      DOMAIN_FILE,
      "export function cast(x: unknown): string { return x as string; }\n",
    );
    expect(
      assertionMessages.some((m) => m.ruleId === "@typescript-eslint/consistent-type-assertions"),
    ).toBe(true);

    const floatingPromiseMessages = await lintSnippet(
      DOMAIN_FILE,
      "async function work(): Promise<void> { return; }\nexport function run(): void { work(); }\n",
    );
    expect(
      floatingPromiseMessages.some((m) => m.ruleId === "@typescript-eslint/no-floating-promises"),
    ).toBe(true);

    const switchMessages = await lintSnippet(
      DOMAIN_FILE,
      'type Mode = "a" | "b";\nexport function pick(mode: Mode): number {\n  switch (mode) {\n    case "a":\n      return 1;\n  }\n}\n',
    );
    expect(
      switchMessages.some((m) => m.ruleId === "@typescript-eslint/switch-exhaustiveness-check"),
    ).toBe(true);
  });
});
