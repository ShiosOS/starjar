import { readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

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

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(readPackageVersion()),
  },
  build: {
    assetsInlineLimit(filePath: string): boolean | undefined {
      if (filePath.endsWith(".woff2") || filePath.endsWith(".woff")) {
        return false;
      }
      return undefined;
    },
  },
  plugins: [vue(), tailwindcss(), cloudflare()],
});
