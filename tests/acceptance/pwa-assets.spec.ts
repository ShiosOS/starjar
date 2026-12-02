import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as v from "valibot";
import { describe, expect, it } from "vitest";

const rootDir = resolve(import.meta.dirname, "../..");
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const manifestSchema = v.object({
  display: v.string(),
  icons: v.array(
    v.object({
      src: v.string(),
      sizes: v.string(),
      type: v.string(),
      purpose: v.string(),
    }),
  ),
});

function readPngDimensions(relativePath: string): { width: number; height: number } {
  const bytes = readFileSync(resolve(rootDir, relativePath));
  expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  expect(bytes.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

describe("Story 1.1: iOS & Android PWA Icons, Manifest, and Mobile Viewport", () => {
  it("ships real PNG icons at exact iOS and Android required dimensions", () => {
    expect(readPngDimensions("public/icons/apple-touch-icon-180.png")).toEqual({
      width: 180,
      height: 180,
    });
    expect(readPngDimensions("public/icons/icon-192.png")).toEqual({
      width: 192,
      height: 192,
    });
    expect(readPngDimensions("public/icons/icon-512.png")).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngDimensions("public/icons/icon-maskable-512.png")).toEqual({
      width: 512,
      height: 512,
    });
  });

  it("declares standalone manifest with any and maskable PNG icons", () => {
    const raw = readFileSync(resolve(rootDir, "public/manifest.webmanifest"), "utf8");
    const manifest = v.parse(manifestSchema, JSON.parse(raw));

    expect(manifest.display).toBe("standalone");
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          src: "/icons/icon-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any",
        }),
        expect.objectContaining({
          src: "/icons/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any",
        }),
        expect.objectContaining({
          src: "/icons/icon-maskable-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        }),
      ]),
    );
  });

  it("configures index.html with iOS standalone, apple-touch-icon, and viewport-fit=cover", () => {
    const html = readFileSync(resolve(rootDir, "index.html"), "utf8");
    expect(html).toContain("viewport-fit=cover");
    expect(html).toContain('name="apple-mobile-web-app-capable"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain("/icons/apple-touch-icon-180.png");
    expect(html).toContain("/manifest.webmanifest");
    expect(html).toContain("<title>Starjar</title>");
    expect(html).not.toMatch(/https?:\/\//i);

    const headers = readFileSync(resolve(rootDir, "public/_headers"), "utf8");
    expect(headers).toContain("Content-Security-Policy:");
    expect(headers).toContain("font-src 'self'");
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain("X-Frame-Options: DENY");
  });
});
