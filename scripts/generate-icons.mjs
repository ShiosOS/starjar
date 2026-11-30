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

function sparkSignedDistance(nx, ny, radius) {
  const ax = Math.abs(nx) / radius;
  const ay = Math.abs(ny) / radius;
  return Math.pow(ax, 0.58) + Math.pow(ay, 0.58) - 1;
}

function renderIcon(size, maskable) {
  const rgba = Buffer.alloc(size * size * 4);
  const sparkRadius = maskable ? 0.42 : 0.54;
  const dotRadius = maskable ? 0.055 : 0.07;
  const dotOffset = maskable ? 0.34 : 0.44;
  const aa = 2.2 / size;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const nx = (u - 0.5) * 2;
      const ny = (v - 0.5) * 2;

      const gradT = clamp(u * 0.45 + v * 0.75, 0, 1);
      let r = lerp(49, 24, gradT);
      let g = lerp(46, 24, gradT);
      let b = lerp(129, 37, gradT);

      const radial = Math.hypot(nx * 0.9, ny * 0.9);
      const glow = clamp(1 - radial * 1.05, 0, 1);
      r = lerp(r, 99, glow * 0.32);
      g = lerp(g, 102, glow * 0.25);
      b = lerp(b, 241, glow * 0.35);

      const dSpark = sparkSignedDistance(nx, ny, sparkRadius);
      const sparkAlpha = clamp(0.5 - dSpark / (aa * 4.5), 0, 1);

      const dDot = Math.hypot(nx - dotOffset, ny + dotOffset) - dotRadius;
      const dotAlpha = clamp(0.5 - dDot / aa, 0, 1);

      if (sparkAlpha > 0) {
        const sparkGrad = clamp((ny + sparkRadius) / (sparkRadius * 2), 0, 1);
        const sr = lerp(254, 251, sparkGrad);
        const sg = lerp(243, 191, sparkGrad);
        const sb = lerp(199, 36, sparkGrad);
        r = lerp(r, sr, sparkAlpha);
        g = lerp(g, sg, sparkAlpha);
        b = lerp(b, sb, sparkAlpha);
      }

      if (dotAlpha > 0) {
        r = lerp(r, 253, dotAlpha);
        g = lerp(g, 230, dotAlpha);
        b = lerp(b, 138, dotAlpha);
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
