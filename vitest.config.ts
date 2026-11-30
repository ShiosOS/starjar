import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: [
            "tests/unit/**/*.spec.ts",
            "tests/guardrails/**/*.spec.ts",
            "tests/acceptance/pwa-assets.spec.ts",
          ],
        },
      },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
          }),
        ],
        test: {
          name: "workers",
          include: ["tests/acceptance/worker/**/*.spec.ts"],
        },
      },
    ],
  },
});
