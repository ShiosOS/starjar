import type { ThemeHeaderEmblem } from "../../../shared/domain/device/device-preferences";
import { assertNever } from "../../../shared/domain/shared/exhaustive";

export type JarKind = "apoth" | "leaf" | "preserve" | "cloche";
export type JarTokenShape = "star" | "heart";

export interface JarKindGeometry {
  readonly bodyPath: string;
  readonly x0: number;
  readonly x1: number;
  readonly bot: number;
  readonly minLevelY: number;
  readonly edge: number;
  readonly step: number;
  readonly rowHeight: number;
  readonly trimRow0: boolean;
  readonly rMin: number;
  readonly rMax: number;
  readonly maxVisualTokens: number;
}

export interface JarToken {
  readonly index: number;
  readonly path: string;
  readonly hiCx: number;
  readonly hiCy: number;
  readonly hiR: number;
}

export interface JarMarkInput {
  readonly id: string;
  readonly title: string;
  readonly cost: number;
  readonly active: boolean;
}

export interface JarMark {
  readonly id: string;
  readonly cost: number;
  readonly label: string;
  readonly hit: boolean;
  readonly y: number;
  readonly yPercent: number;
}

export const JAR_VIEWBOX_WIDTH = 260;
export const JAR_VIEWBOX_HEIGHT = 330;
export const FAWN_SPRITE_WIDTH = 166;
const FAWN_SPRITE_ASPECT = 512 / 459;
export const FAWN_SPRITE_HEIGHT = FAWN_SPRITE_WIDTH / FAWN_SPRITE_ASPECT;

export const JAR_KINDS: Readonly<Record<JarKind, JarKindGeometry>> = {
  apoth: {
    bodyPath:
      "M72 104 C30 112 22 150 22 200 L22 262 C22 296 46 312 80 312 L180 312 C214 312 238 296 238 262 L238 200 C238 150 230 112 188 104 Z",
    x0: 38,
    x1: 224,
    bot: 302,
    minLevelY: 132,
    edge: 22,
    step: 17.5,
    rowHeight: 15.0,
    trimRow0: true,
    rMin: 10.5,
    rMax: 12.5,
    maxVisualTokens: 85,
  },
  leaf: {
    bodyPath:
      "M72 104 C30 112 22 150 22 200 L22 262 C22 296 46 312 80 312 L180 312 C214 312 238 296 238 262 L238 200 C238 150 230 112 188 104 Z",
    x0: 38,
    x1: 224,
    bot: 302,
    minLevelY: 132,
    edge: 22,
    step: 17.5,
    rowHeight: 15.0,
    trimRow0: true,
    rMin: 10.5,
    rMax: 12.5,
    maxVisualTokens: 85,
  },
  preserve: {
    bodyPath:
      "M46 126 C32 126 26 136 26 154 L26 282 C26 302 40 312 62 312 L198 312 C220 312 234 302 234 282 L234 154 C234 136 228 126 214 126 Z",
    x0: 40,
    x1: 222,
    bot: 302,
    minLevelY: 148,
    edge: 26,
    step: 17.5,
    rowHeight: 15.0,
    trimRow0: true,
    rMin: 10.5,
    rMax: 12.5,
    maxVisualTokens: 80,
  },
  cloche: {
    bodyPath: "M30 294 L30 148 A100 94 0 0 1 230 148 L230 294 Z",
    x0: 44,
    x1: 216,
    bot: 290,
    minLevelY: 196,
    edge: 30,
    step: 16.5,
    rowHeight: 13.0,
    trimRow0: false,
    rMin: 9.5,
    rMax: 11.0,
    maxVisualTokens: 65,
  },
};

export function jarKindForEmblem(emblem: ThemeHeaderEmblem): JarKind {
  switch (emblem) {
    case "antler_star":
      return "cloche";
    case "heart":
      return "preserve";
    case "leaf":
      return "leaf";
    case "star":
      return "apoth";
    default:
      return assertNever(emblem, "Unhandled theme header emblem");
  }
}

export function tokenShapeForEmblem(emblem: ThemeHeaderEmblem): JarTokenShape {
  return emblem === "heart" ? "heart" : "star";
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rowXs(geom: JarKindGeometry, row: number): number[] {
  const offset = row % 2 === 1 ? geom.step / 2 : 0;
  const xs: number[] = [];
  let x = geom.x0 + offset;
  while (x <= geom.x1) {
    xs.push(x);
    x += geom.step;
  }
  if (row === 0 && geom.trimRow0 && xs.length > 2) {
    return xs.slice(1, -1);
  }
  return xs;
}

function starPath(cx: number, cy: number, radius: number, rot: number, inner = 0.55): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const angle = rot + (i * Math.PI) / 5 - Math.PI / 2;
    const rr = i % 2 === 0 ? radius : radius * inner;
    const px = (cx + rr * Math.cos(angle)).toFixed(1);
    const py = (cy + rr * Math.sin(angle)).toFixed(1);
    pts.push(`${px},${py}`);
  }
  return `M${pts.join(" L")}Z`;
}

function heartPath(cx: number, cy: number, radius: number, rot: number): string {
  const pts: string[] = [];
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  for (let k = 0; k < 28; k += 1) {
    const t = (k / 28) * 2 * Math.PI;
    const sinT = Math.sin(t);
    const xRaw = 16 * sinT * sinT * sinT;
    const yRaw = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    const sx = (xRaw * radius) / 17;
    const sy = (yRaw * radius) / 17;
    const xr = sx * cosR - sy * sinR;
    const yr = sx * sinR + sy * cosR;
    pts.push(`${(cx + xr).toFixed(1)},${(cy + yr).toFixed(1)}`);
  }
  return `M${pts.join(" L")}Z`;
}

export function computeVisualScale(
  kind: JarKind,
  balance: number,
  marks: readonly { readonly cost: number }[],
): number {
  const maxVisual = JAR_KINDS[kind].maxVisualTokens;
  let maxVal = Math.max(0, balance);
  for (const mark of marks) {
    if (mark.cost > maxVal) {
      maxVal = mark.cost;
    }
  }
  if (maxVal <= maxVisual) {
    return 1;
  }
  return maxVisual / maxVal;
}

export function levelY(kind: JarKind, visualCount: number): number {
  const geom = JAR_KINDS[kind];
  if (visualCount <= 0) {
    return geom.bot - 4;
  }
  const avgRow = (rowXs(geom, 1).length + rowXs(geom, 2).length) / 2;
  const firstRow = rowXs(geom, 0).length;
  const rows =
    visualCount > firstRow ? 1 + (visualCount - firstRow) / avgRow : visualCount / firstRow;
  const rawY = geom.bot - 8 - rows * geom.rowHeight + 4;
  return Math.max(geom.minLevelY, Math.min(geom.bot - 4, rawY));
}

export function buildJarTokens(
  kind: JarKind,
  visualCount: number,
  seed: number,
  shape: JarTokenShape,
): readonly JarToken[] {
  const count = Math.max(0, Math.min(JAR_KINDS[kind].maxVisualTokens, Math.round(visualCount)));
  if (count <= 0) {
    return [];
  }
  const geom = JAR_KINDS[kind];
  const rand = createMulberry32(seed);
  const tokens: JarToken[] = [];
  let row = 0;

  while (tokens.length < count && row < 20) {
    const yBase = geom.bot - 8 - row * geom.rowHeight;
    const xs = rowXs(geom, row);
    for (let i = xs.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = xs[i];
      const swapVal = xs[j];
      if (tmp !== undefined && swapVal !== undefined) {
        xs[i] = swapVal;
        xs[j] = tmp;
      }
    }
    for (const baseX of xs) {
      if (tokens.length >= count) {
        break;
      }
      const x = baseX + (rand() * 5.2 - 2.6);
      const y = yBase + (rand() * 5.2 - 2.6);
      const rot = rand() * 6.28;
      const radius = geom.rMin + rand() * (geom.rMax - geom.rMin);
      const path =
        shape === "star"
          ? starPath(x, y, radius, rot)
          : heartPath(x, y, radius * 0.98, rot * 0.15 - 0.4);
      tokens.push({
        index: tokens.length,
        path,
        hiCx: Number((x - radius * 0.28).toFixed(1)),
        hiCy: Number((y - radius * 0.3).toFixed(1)),
        hiR: Number((radius * 0.15).toFixed(1)),
      });
    }
    row += 1;
  }

  return tokens;
}

export function selectJarMarks(
  rewards: readonly JarMarkInput[],
  balance: number,
  pinnedRewardId: string | null,
  kind: JarKind,
): readonly JarMark[] {
  const eligible = rewards
    .filter((item) => item.active && item.cost > 0)
    .slice()
    .sort((a, b) => a.cost - b.cost);

  if (eligible.length === 0) {
    return [];
  }

  const chosen: JarMarkInput[] = [];
  const addCandidate = (candidate: JarMarkInput | undefined): void => {
    if (candidate === undefined || chosen.some((item) => item.id === candidate.id)) {
      return;
    }
    chosen.push(candidate);
  };

  if (pinnedRewardId !== null) {
    addCandidate(eligible.find((item) => item.id === pinnedRewardId));
  }

  if (eligible.length <= 3) {
    for (const item of eligible) {
      addCandidate(item);
    }
  } else {
    const highest = eligible[eligible.length - 1];
    const upcoming = eligible.find((item) => item.cost > balance);
    const lowest = eligible[0];
    const mid = eligible[Math.floor((eligible.length - 1) / 2)];
    addCandidate(lowest);
    addCandidate(upcoming ?? mid);
    addCandidate(highest);
    for (const item of eligible) {
      if (chosen.length >= 3) {
        break;
      }
      addCandidate(item);
    }
  }

  const sortedChosen = chosen.slice(0, 3).sort((a, b) => b.cost - a.cost);
  const scale = computeVisualScale(kind, balance, sortedChosen);
  const minGap = 24;
  const geom = JAR_KINDS[kind];
  const minMarkY = Math.max(geom.minLevelY - 8, kind === "cloche" ? 138 : geom.minLevelY - 6);
  const maxMarkY = geom.bot - 14;

  const placed: JarMark[] = [];
  for (const item of sortedChosen) {
    const rawY = Math.max(minMarkY, Math.min(maxMarkY, levelY(kind, item.cost * scale)));
    const collides = placed.some((prev) => Math.abs(prev.y - rawY) < minGap);
    if (collides && item.id !== pinnedRewardId) {
      continue;
    }
    placed.push({
      id: item.id,
      cost: item.cost,
      label: item.title,
      hit: balance >= item.cost,
      y: rawY,
      yPercent: (rawY / JAR_VIEWBOX_HEIGHT) * 100,
    });
  }

  return placed;
}

export function fawnYPosition(kind: JarKind, visualCount: number): number {
  const geom = JAR_KINDS[kind];
  if (visualCount <= 0) {
    return geom.bot + 2 - FAWN_SPRITE_HEIGHT;
  }
  const minTopY = 58;
  return Math.max(minTopY, levelY(kind, visualCount) + 10 - FAWN_SPRITE_HEIGHT);
}
