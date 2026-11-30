import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "../public/icons");
mkdirSync(outDir, { recursive: true });

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const lengthBytes = Buffer.alloc(4);
  lengthBytes.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBytes = Buffer.alloc(4);
  crcBytes.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lengthBytes, typeBytes, data, crcBytes]);
}

function encodePng(size, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sdRoundedBox(px, py, bx, by, radius) {
  const qx = Math.abs(px) - bx + radius;
  const qy = Math.abs(py) - by + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function sparkSignedDistance(nx, ny, radius) {
  const ax = Math.abs(nx) / radius;
  const ay = Math.abs(ny) / radius;
  return Math.pow(ax, 0.56) + Math.pow(ay, 0.56) - 1;
}

function renderIcon(size, maskable) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = maskable ? 0.78 : 0.96;
  const aa = 2.2 / size;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const nx = ((u - 0.5) * 2) / scale;
      const ny = ((v - 0.5) * 2) / scale;

      // Warm deep slate-charcoal backdrop with subtle golden inner warmth
      const gradT = clamp(u * 0.35 + v * 0.85, 0, 1);
      let r = lerp(31, 18, gradT);
      let g = lerp(36, 22, gradT);
      let b = lerp(46, 30, gradT);

      // Soft warm ambient halo behind the star inside the jar
      const starCenterY = 0.14;
      const radial = Math.hypot(nx * 0.95, (ny - starCenterY) * 0.95);
      const glow = clamp(1 - radial * 1.15, 0, 1);
      r = lerp(r, 245, glow * glow * 0.24);
      g = lerp(g, 180, glow * glow * 0.18);
      b = lerp(b, 72, glow * glow * 0.08);

      // Jar body (rounded rectangle)
      const dJarBody = sdRoundedBox(nx, ny - 0.14, 0.44, 0.5, 0.16);
      const jarFillAlpha = clamp(0.5 - dJarBody / aa, 0, 1);
      const jarStrokeAlpha = clamp(0.5 - (Math.abs(dJarBody) - 0.045) / aa, 0, 1);

      // Jar neck + lid
      const dNeck = sdRoundedBox(nx, ny + 0.39, 0.26, 0.07, 0.03);
      const dLid = sdRoundedBox(nx, ny + 0.49, 0.33, 0.065, 0.045);
      const neckAlpha = clamp(0.5 - dNeck / aa, 0, 1);
      const lidAlpha = clamp(0.5 - dLid / aa, 0, 1);

      // Subtle frosted glass tint inside jar
      if (jarFillAlpha > 0) {
        const glassT = clamp((nx + 0.44) / 0.88, 0, 1);
        const gr = lerp(255, 226, glassT);
        const gg = lerp(252, 232, glassT);
        const gb = lerp(244, 240, glassT);
        r = lerp(r, gr, jarFillAlpha * 0.1);
        g = lerp(g, gg, jarFillAlpha * 0.1);
        b = lerp(b, gb, jarFillAlpha * 0.11);
      }

      // Subtle vertical glass highlight on left wall
      const dHighlight = sdRoundedBox(nx + 0.27, ny - 0.16, 0.032, 0.26, 0.03);
      const highlightAlpha = clamp(0.5 - dHighlight / aa, 0, 1) * jarFillAlpha;
      if (highlightAlpha > 0) {
        r = lerp(r, 255, highlightAlpha * 0.22);
        g = lerp(g, 252, highlightAlpha * 0.22);
        b = lerp(b, 245, highlightAlpha * 0.22);
      }

      // Jar glass outline (warm alabaster)
      if (jarStrokeAlpha > 0) {
        r = lerp(r, 238, jarStrokeAlpha * 0.85);
        g = lerp(g, 232, jarStrokeAlpha * 0.85);
        b = lerp(b, 222, jarStrokeAlpha * 0.85);
      }

      // Neck band & warm brass/gold lid
      if (neckAlpha > 0) {
        r = lerp(r, 214, neckAlpha * 0.82);
        g = lerp(g, 206, neckAlpha * 0.82);
        b = lerp(b, 194, neckAlpha * 0.82);
      }
      if (lidAlpha > 0) {
        const lidGrad = clamp((ny + 0.55) / 0.13, 0, 1);
        r = lerp(r, lerp(246, 217, lidGrad), lidAlpha);
        g = lerp(g, lerp(206, 159, lidGrad), lidAlpha);
        b = lerp(b, lerp(116, 67, lidGrad), lidAlpha);
      }

      // Main glowing 4-point star centered inside the jar
      const dSpark = sparkSignedDistance(nx, ny - starCenterY, 0.27);
      const sparkAlpha = clamp(0.5 - dSpark / (aa * 4.2), 0, 1);
      if (sparkAlpha > 0) {
        const sparkGrad = clamp((ny - starCenterY + 0.27) / 0.54, 0, 1);
        r = lerp(r, lerp(255, 251, sparkGrad), sparkAlpha);
        g = lerp(g, lerp(248, 191, sparkGrad), sparkAlpha);
        b = lerp(b, lerp(214, 36, sparkGrad), sparkAlpha);
      }

      // Secondary tiny star sparkle upper-right inside the jar
      const dMini = sparkSignedDistance(nx - 0.18, ny + 0.08, 0.085);
      const miniAlpha = clamp(0.5 - dMini / (aa * 3.5), 0, 1);
      if (miniAlpha > 0) {
        r = lerp(r, 254, miniAlpha * 0.92);
        g = lerp(g, 240, miniAlpha * 0.92);
        b = lerp(b, 168, miniAlpha * 0.92);
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(clamp(r, 0, 255));
      rgba[idx + 1] = Math.round(clamp(g, 0, 255));
      rgba[idx + 2] = Math.round(clamp(b, 0, 255));
      rgba[idx + 3] = 255;
    }
  }

  return encodePng(size, rgba);
}

const targets = [
  { file: "apple-touch-icon-180.png", size: 180, maskable: false },
  { file: "icon-192.png", size: 192, maskable: false },
  { file: "icon-512.png", size: 512, maskable: false },
  { file: "icon-maskable-512.png", size: 512, maskable: true },
];

for (const target of targets) {
  writeFileSync(resolve(outDir, target.file), renderIcon(target.size, target.maskable));
}
