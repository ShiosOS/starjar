import { resolve } from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const rootDir = resolve(import.meta.dirname, "../..");
const eslint = new ESLint({ cwd: rootDir });

const DOMAIN_FILE = "src/domain/shared/health.ts";
const PRESENTATION_UI_FILE = "src/presentation/shell/App.vue";

async function lintSnippet(relativeFilePath: string, code: string) {
  const results = await eslint.lintText(code, {
    filePath: resolve(rootDir, relativeFilePath),
  });
  const messages = results[0]?.messages ?? [];
  expect(messages.every((m) => m.fatal !== true)).toBe(true);
  return messages;
}

describe("Story 1.1: Deterministic DDD, TypeScript & No-Slop Guardrails", () => {
  beforeAll(async () => {
    await lintSnippet(DOMAIN_FILE, "export const warmed = true;\n");
  }, 30_000);

  it("rejects external package imports inside src/domain", async () => {
    const messages = await lintSnippet(
      DOMAIN_FILE,
      'import { ref } from "vue";\nexport const count = ref(0);\n',
    );
    expect(messages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
  });

  it("rejects src/domain importing from src/infrastructure", async () => {
    const messages = await lintSnippet(
      DOMAIN_FILE,
      'import type { HouseholdDurableObject } from "../../infrastructure/cloudflare/worker";\nexport type Bad = HouseholdDurableObject;\n',
    );
    expect(messages.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);
  });

  it("rejects presentation UI importing directly from src/infrastructure", async () => {
    const messages = await lintSnippet(
      PRESENTATION_UI_FILE,
      '<script setup lang="ts">\nimport { createHttpHealthClient } from "../../infrastructure/sync/health-client";\nexport const client = createHttpHealthClient();\n</script>\n<template><div /></template>\n',
    );
    expect(messages.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);
  });

  it("rejects presentation UI importing watch or watchEffect from vue", async () => {
    const messages = await lintSnippet(
      PRESENTATION_UI_FILE,
      '<script setup lang="ts">\nimport { ref, watch } from "vue";\nconst x = ref(0);\nwatch(x, () => undefined);\n</script>\n<template><div>{{ x }}</div></template>\n',
    );
    expect(messages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
  });

  it("rejects v-html in Vue presentation components", async () => {
    const messages = await lintSnippet(
      PRESENTATION_UI_FILE,
      '<script setup lang="ts">\nconst content = "<b>hi</b>";\n</script>\n<template><div v-html="content" /></template>\n',
    );
    expect(messages.some((m) => m.ruleId === "vue/no-v-html")).toBe(true);
  });

  it("rejects any, @ts-ignore, eslint-disable, console.log, and TODO slop", async () => {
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

    const todoMessages = await lintSnippet(
      DOMAIN_FILE,
      "// TODO: fix later\nexport const x = 1;\n",
    );
    expect(todoMessages.some((m) => m.ruleId === "no-warning-comments")).toBe(true);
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
