import { readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig, type Plugin } from "vite";

function readPackageVersion(): string {
  const raw: unknown = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
  if (
    typeof raw === "object" &&
    raw !== null &&
    "version" in raw &&
    typeof raw.version === "string" &&
    raw.version.length > 0
  ) {
    return raw.version;
  }
  return "1.0.0";
}

function demoHtmlPlugin(): Plugin {
  return {
    name: "starjar-demo-html",
    transformIndexHtml: {
      order: "pre",
      handler(html: string): string {
        return html
          .replace(/\s*<link rel="manifest" href="\/manifest\.webmanifest" \/>/, "")
          .replaceAll('href="/icons/', 'href="icons/');
      },
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const isDemo = mode === "demo";
  const rawBase = process.env["DEMO_BASE"];
  const demoBase = rawBase !== undefined && rawBase.length > 0 ? rawBase : "./";

  return {
    base: isDemo ? demoBase : "/",
    define: {
      __APP_VERSION__: JSON.stringify(readPackageVersion()),
      __DEMO_MODE__: JSON.stringify(isDemo),
    },
    build: {
      ...(isDemo ? { outDir: "dist-demo" } : {}),
      assetsInlineLimit(filePath: string): boolean | undefined {
        if (filePath.endsWith(".woff2") || filePath.endsWith(".woff")) {
          return false;
        }
        return undefined;
      },
    },
    plugins: [
      vue(),
      tailwindcss(),
      ...(isDemo
        ? [demoHtmlPlugin()]
        : [
            cloudflare(
              command === "serve"
                ? {
                    config(workerConfig) {
                      return {
                        vars: {
                          ...workerConfig.vars,
                          DEV_AUTH_BYPASS: "true",
                        },
                      };
                    },
                  }
                : undefined,
            ),
          ]),
    ],
  };
});
