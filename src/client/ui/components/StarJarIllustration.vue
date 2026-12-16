<script setup lang="ts">
import { computed, ref, useId } from "vue";
import type {
  ThemeHeaderEmblem,
  ThemeMode,
} from "../../../shared/domain/device/device-preferences";
import { assertNever } from "../../../shared/domain/shared/exhaustive";
import type { BalanceChangeMotion } from "../../application/controller-types";
import type { DecryptedRewardItem } from "../../application/ports";
import fawnDarkUrl from "../assets/jars/fawn-dark.webp";
import fawnLightUrl from "../assets/jars/fawn-light.webp";
import {
  buildJarTokens,
  computeVisualScale,
  FAWN_SPRITE_HEIGHT,
  FAWN_SPRITE_WIDTH,
  fawnYPosition,
  JAR_KINDS,
  JAR_VIEWBOX_HEIGHT,
  JAR_VIEWBOX_WIDTH,
  jarKindForEmblem,
  selectJarMarks,
  tokenShapeForEmblem,
} from "./jar-geometry";

const props = withDefaults(
  defineProps<{
    emblem: ThemeHeaderEmblem;
    mode: ThemeMode;
    balance?: number;
    rewards?: readonly DecryptedRewardItem[];
    pinnedRewardId?: string | null;
    balanceChange?: BalanceChangeMotion | null;
    size?: "hero" | "compact" | "mini";
    interactive?: boolean;
    showMarks?: boolean;
  }>(),
  {
    balance: 0,
    rewards: () => [],
    pinnedRewardId: null,
    balanceChange: null,
    size: "hero",
    interactive: true,
    showMarks: true,
  },
);

const instanceId = useId();
const clipId = `sj-clip-${instanceId}`;
const ginghamId = `sj-gingham-${instanceId}`;

const tapNonce = ref(0);
const tapBalanceNonce = ref(0);

const kind = computed(() => jarKindForEmblem(props.emblem));
const shape = computed(() => tokenShapeForEmblem(props.emblem));
const geom = computed(() => JAR_KINDS[kind.value]);

const markInputs = computed(() =>
  props.rewards.map((item) => ({
    id: item.reward.id,
    title: item.payload.title,
    cost: item.reward.cost,
    active: item.reward.active,
  })),
);

const marks = computed(() =>
  selectJarMarks(markInputs.value, props.balance, props.pinnedRewardId, kind.value),
);

const visualScale = computed(() => computeVisualScale(kind.value, props.balance, marks.value));

const visualCount = computed(() =>
  Math.max(
    0,
    Math.min(
      geom.value.maxVisualTokens,
      Math.round(Math.max(0, props.balance) * visualScale.value),
    ),
  ),
);

const tokens = computed(() => buildJarTokens(kind.value, visualCount.value, 7, shape.value));

const popCount = computed(() => {
  const change = props.balanceChange;
  if (change?.direction !== "up" || tokens.value.length === 0) {
    return 0;
  }
  const scaledDelta = Math.max(1, Math.round(Math.max(1, change.delta) * visualScale.value));
  return Math.min(scaledDelta, tokens.value.length, 18);
});

const popStartIndex = computed(() => Math.max(0, tokens.value.length - popCount.value));

function tokenAnimClass(index: number): string {
  if (props.balanceChange?.direction === "up" && index >= popStartIndex.value) {
    return "sj-jar-token-pop";
  }
  return "";
}

function tokenAnimStyle(index: number): Record<string, string> | undefined {
  if (props.balanceChange?.direction === "up" && index >= popStartIndex.value) {
    const step = index - popStartIndex.value;
    return { "--pop-delay": `${step * 35}ms` };
  }
  return undefined;
}

const fawnUrl = computed(() => (props.mode === "dark" ? fawnDarkUrl : fawnLightUrl));
const fawnX = computed(() => (JAR_VIEWBOX_WIDTH - FAWN_SPRITE_WIDTH) / 2);
const fawnY = computed(() => fawnYPosition(kind.value, visualCount.value));

const jarMotion = computed<{ readonly key: string; readonly className: string }>(() => {
  const currentBalanceNonce = props.balanceChange?.nonce ?? 0;
  if (tapNonce.value > 0 && tapBalanceNonce.value === currentBalanceNonce) {
    return { key: `tap-${tapNonce.value}`, className: "sj-jar-tap-rock" };
  }
  if (props.balanceChange !== null) {
    return {
      key: `bal-${props.balanceChange.nonce}`,
      className: props.balanceChange.direction === "up" ? "sj-jar-clink-up" : "sj-jar-clink-down",
    };
  }
  return { key: "idle", className: "" };
});

const sizeClass = computed(() => {
  switch (props.size) {
    case "mini":
      return "w-[68px]";
    case "compact":
      return "w-[148px]";
    case "hero":
      return "w-[196px] sm:w-[222px] lg:w-[250px]";
    default:
      return assertNever(props.size, "Unhandled jar size");
  }
});

const preserveScallopsPath = computed(() => {
  let d = "M36 112 C36 62 224 62 224 112 L230 122";
  for (let i = 0; i < 8; i += 1) {
    const cx = 226 - i * 24 - 12;
    const cy = i % 2 === 0 ? 136 : 134;
    const ex = 226 - (i + 1) * 24;
    d += ` Q${cx} ${cy} ${ex} 122`;
  }
  return `${d} Z`;
});

const highlightX = computed(() => JAR_VIEWBOX_WIDTH - geom.value.edge - 18);
const tickX = computed(() => geom.value.edge + 4);

function handleTap(): void {
  if (!props.interactive) {
    return;
  }
  tapBalanceNonce.value = props.balanceChange?.nonce ?? 0;
  tapNonce.value += 1;
}
</script>

<template>
  <component
    :is="interactive ? 'button' : 'div'"
    :type="interactive ? 'button' : undefined"
    :aria-label="interactive ? 'Tap jar' : undefined"
    :class="[
      'relative block aspect-[260/330] shrink-0 select-none',
      sizeClass,
      interactive
        ? 'bg-transparent p-0 transition-opacity focus-visible:rounded-2xl focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'
        : 'pointer-events-none',
    ]"
    @click="handleTap"
  >
    <div
      v-if="showMarks && size === 'hero' && marks.length > 0"
      aria-hidden="true"
      class="pointer-events-none absolute inset-y-0 right-[calc(100%-6px)] z-10 w-44 sm:w-48 lg:w-56"
    >
      <div
        v-for="mark in marks"
        :key="mark.id"
        :style="{ top: `${mark.yPercent}%` }"
        :class="[
          'absolute right-0 flex max-w-full -translate-y-1/2 items-center justify-end gap-1.5 text-right text-[12px] leading-tight whitespace-nowrap',
          mark.hit ? 'text-on-stage-muted' : 'text-on-stage',
        ]"
      >
        <span class="truncate font-medium">
          <strong class="font-bold tabular-nums">{{ mark.cost }}</strong>
          {{ " " }}
          <span>{{ mark.label }}</span>
          <span v-if="mark.hit" class="ml-0.5">&#10003;</span>
        </span>
        <span class="h-[1.5px] w-4 shrink-0 bg-on-stage opacity-70 sm:w-5" />
      </div>
    </div>

    <div :key="jarMotion.key" :class="['h-full w-full', jarMotion.className]">
      <svg
        :viewBox="`0 0 ${JAR_VIEWBOX_WIDTH} ${JAR_VIEWBOX_HEIGHT}`"
        overflow="visible"
        class="block h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <clipPath :id="clipId">
            <path :d="geom.bodyPath" />
          </clipPath>
          <pattern
            v-if="kind === 'preserve'"
            :id="ginghamId"
            width="18"
            height="18"
            patternUnits="userSpaceOnUse"
          >
            <rect width="18" height="18" fill="var(--jar-gingham)" />
            <rect width="9" height="18" fill="var(--jar-cloth)" opacity="0.5" />
            <rect width="18" height="9" fill="var(--jar-cloth)" opacity="0.5" />
          </pattern>
        </defs>

        <!-- Drop shadow under jar base -->
        <ellipse
          cx="130"
          cy="322"
          rx="108"
          ry="8"
          fill="var(--jar-black)"
          fill-opacity="var(--jar-shadow)"
        />

        <!-- Neck glass behind cork/cloth (non-cloche jars) -->
        <rect
          v-if="kind === 'apoth' || kind === 'leaf'"
          x="86"
          y="84"
          width="88"
          height="24"
          fill="var(--jar-white)"
          fill-opacity="var(--jar-glass)"
          stroke="var(--jar-ol)"
          stroke-width="3"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <rect
          v-else-if="kind === 'preserve'"
          x="50"
          y="106"
          width="160"
          height="24"
          rx="6"
          fill="var(--jar-white)"
          fill-opacity="var(--jar-glass)"
          stroke="var(--jar-ol)"
          stroke-width="3"
          stroke-linejoin="round"
          stroke-linecap="round"
        />

        <!-- Translucent glass body -->
        <path :d="geom.bodyPath" fill="var(--jar-white)" fill-opacity="var(--jar-glass)" />

        <!-- Interior clipped contents: sprig + tokens + BJD fawn -->
        <g :clip-path="`url(#${clipId})`">
          <g v-if="kind === 'leaf'">
            <path
              d="M110 245 C120 205 135 170 156 142"
              fill="none"
              stroke="var(--jar-ol)"
              stroke-width="3.2"
              stroke-linecap="round"
            />
            <ellipse
              cx="144"
              cy="158"
              rx="18"
              ry="8"
              fill="var(--jar-leaf)"
              stroke="var(--jar-ol)"
              stroke-width="2.6"
              transform="rotate(-38 144 158)"
            />
            <ellipse
              cx="122"
              cy="192"
              rx="18"
              ry="8"
              fill="var(--jar-leaf)"
              stroke="var(--jar-ol)"
              stroke-width="2.6"
              transform="rotate(28 122 192)"
            />
            <ellipse
              cx="152"
              cy="198"
              rx="17"
              ry="8"
              fill="var(--jar-leaf)"
              stroke="var(--jar-ol)"
              stroke-width="2.6"
              transform="rotate(-30 152 198)"
            />
            <ellipse
              cx="120"
              cy="226"
              rx="16"
              ry="7.5"
              fill="var(--jar-leaf)"
              stroke="var(--jar-ol)"
              stroke-width="2.6"
              transform="rotate(20 120 226)"
            />
            <ellipse
              cx="164"
              cy="142"
              rx="14"
              ry="7"
              fill="var(--jar-leaf)"
              stroke="var(--jar-ol)"
              stroke-width="2.6"
              transform="rotate(-55 164 142)"
            />
          </g>

          <g
            v-for="token in tokens"
            :key="`${balanceChange?.nonce ?? 0}-${token.index}`"
            :class="tokenAnimClass(token.index)"
            :style="tokenAnimStyle(token.index)"
          >
            <path
              :d="token.path"
              fill="var(--jar-g2)"
              stroke="var(--jar-g3)"
              stroke-width="2"
              stroke-linejoin="round"
            />
            <circle
              :cx="token.hiCx"
              :cy="token.hiCy"
              :r="token.hiR"
              fill="var(--jar-white)"
              opacity="0.8"
            />
          </g>

          <g
            v-if="kind === 'cloche'"
            class="transition-[transform] duration-500 ease-out"
            :style="{ transform: `translateY(${fawnY.toFixed(1)}px)` }"
          >
            <g
              :key="balanceChange?.nonce ?? 0"
              :class="balanceChange?.direction === 'up' ? 'sj-fawn-lift' : ''"
            >
              <image
                :href="fawnUrl"
                :x="fawnX.toFixed(1)"
                y="0"
                :width="FAWN_SPRITE_WIDTH"
                :height="FAWN_SPRITE_HEIGHT.toFixed(1)"
                preserveAspectRatio="xMidYMid meet"
              />
            </g>
          </g>
        </g>

        <!-- Double-rim saucer base for cloche -->
        <g v-if="kind === 'cloche'">
          <path
            d="M18 296 C18 286 242 286 242 296 L242 304 C242 316 192 321 130 321 C68 321 18 316 18 304 Z"
            fill="var(--jar-base)"
            stroke="var(--jar-ol)"
            stroke-width="2.8"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <path
            d="M22 298 C22 308 70 314 130 314 C190 314 238 308 238 298"
            fill="none"
            stroke="var(--jar-ol)"
            stroke-width="2"
            stroke-linecap="round"
          />
          <path
            d="M30 294 L230 294"
            stroke="var(--jar-ol)"
            stroke-width="2.6"
            stroke-linecap="round"
          />
        </g>

        <!-- Jar body outline -->
        <path
          :d="geom.bodyPath"
          fill="none"
          stroke="var(--jar-ol)"
          :stroke-width="kind === 'cloche' ? '2.8' : '3'"
          stroke-linejoin="round"
          stroke-linecap="round"
        />

        <!-- Inner glass specular highlights -->
        <g v-if="kind === 'cloche'">
          <path
            d="M80 76 C54 91 37 120 37 152 L37 195"
            fill="none"
            stroke="var(--jar-white)"
            stroke-opacity="0.45"
            stroke-width="2.4"
            stroke-linecap="round"
          />
          <path
            d="M180 76 C206 91 223 120 223 152 L223 272"
            fill="none"
            stroke="var(--jar-white)"
            stroke-opacity="0.45"
            stroke-width="2.4"
            stroke-linecap="round"
          />
        </g>
        <g v-else>
          <path
            :d="`M${highlightX} ${geom.bot - 90} L${highlightX} ${geom.bot - 30}`"
            stroke="var(--jar-white)"
            stroke-opacity="var(--jar-hi)"
            stroke-width="5"
            stroke-linecap="round"
          />
          <circle
            :cx="highlightX"
            :cy="geom.bot - 104"
            r="3"
            fill="var(--jar-white)"
            fill-opacity="var(--jar-hi)"
          />
        </g>

        <!-- Etched glass tick marks -->
        <line
          v-for="mark in marks"
          :key="`tick-${mark.id}`"
          :x1="tickX"
          :x2="tickX + 15"
          :y1="mark.y.toFixed(1)"
          :y2="mark.y.toFixed(1)"
          stroke="var(--on-stage)"
          stroke-opacity="0.85"
          stroke-width="2.4"
          stroke-linecap="round"
        />

        <!-- Front lids, corks, cloth, knobs, ribbons & sparkles -->
        <g v-if="kind === 'apoth' || kind === 'leaf'">
          <path
            d="M84 44 L176 44 Q184 44 182 52 L174 82 L86 82 L78 52 Q76 44 84 44 Z"
            fill="var(--jar-cork)"
            stroke="var(--jar-ol)"
            stroke-width="3"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <rect
            x="74"
            y="76"
            width="112"
            height="14"
            rx="7"
            fill="var(--jar-white)"
            fill-opacity="0.22"
            stroke="var(--jar-ol)"
            stroke-width="3"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <circle cx="104" cy="58" r="2.6" fill="var(--jar-cork2)" />
          <circle cx="130" cy="66" r="2.4" fill="var(--jar-cork2)" />
          <circle cx="156" cy="57" r="2.6" fill="var(--jar-cork2)" />
          <path
            d="M90 52 C102 49 114 49 122 50"
            fill="none"
            stroke="var(--jar-white)"
            stroke-opacity="0.55"
            stroke-width="3"
            stroke-linecap="round"
          />
        </g>

        <g v-else-if="kind === 'preserve'">
          <path
            :d="preserveScallopsPath"
            :fill="`url(#${ginghamId})`"
            stroke="var(--jar-ol)"
            stroke-width="3"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <path
            d="M38 108 C90 116 170 116 222 108"
            fill="none"
            stroke="var(--jar-twine)"
            stroke-width="5.5"
            stroke-linecap="round"
          />
          <path
            d="M128 114 C112 98 98 104 104 114 C108 122 120 118 128 114 C136 98 152 102 150 112 C148 122 136 118 128 114 Z"
            fill="var(--jar-twine)"
            stroke="var(--jar-ol)"
            stroke-width="2.4"
            stroke-linejoin="round"
          />
          <path
            d="M126 116 L116 136 M130 116 L142 134"
            stroke="var(--jar-twine)"
            stroke-width="4.5"
            stroke-linecap="round"
          />
          <path
            d="M160 112 C170 96 180 86 192 80"
            fill="none"
            stroke="var(--jar-ol)"
            stroke-width="2.4"
            stroke-linecap="round"
          />
          <ellipse
            cx="176"
            cy="92"
            rx="8"
            ry="4"
            fill="var(--jar-leaf)"
            stroke="var(--jar-ol)"
            stroke-width="1.8"
            transform="rotate(-50 176 92)"
          />
          <ellipse
            cx="186"
            cy="84"
            rx="8"
            ry="4"
            fill="var(--jar-leaf)"
            stroke="var(--jar-ol)"
            stroke-width="1.8"
            transform="rotate(10 186 84)"
          />
          <ellipse
            cx="168"
            cy="104"
            rx="7"
            ry="3.5"
            fill="var(--jar-leaf)"
            stroke="var(--jar-ol)"
            stroke-width="1.8"
            transform="rotate(20 168 104)"
          />
        </g>

        <g v-else>
          <g
            :key="balanceChange?.nonce ?? 0"
            :class="balanceChange?.direction === 'up' || tapNonce > 0 ? 'sj-cloche-twinkle' : ''"
          >
            <circle cx="106" cy="18" r="1.8" fill="var(--on-stage)" />
            <circle cx="154" cy="18" r="1.8" fill="var(--on-stage)" />
            <path
              d="M130 6 Q130 12 136 12 Q130 12 130 18 Q130 12 124 12 Q130 12 130 6 Z"
              fill="var(--on-stage)"
            />
          </g>
          <ellipse
            cx="130"
            cy="40"
            rx="15"
            ry="13"
            fill="var(--jar-knob)"
            stroke="var(--jar-ol)"
            stroke-width="2.8"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <path
            d="M121 36 C122 32 126 30 130 30 M139 36 C138 33 136 31 134 30.5"
            fill="none"
            stroke="var(--jar-knob-hi)"
            stroke-width="1.8"
            stroke-linecap="round"
          />
          <path
            d="M126 58 L113 84 L120 79 L124 85 L129 61 Z"
            fill="var(--jar-rib)"
            stroke="var(--jar-rib-ol)"
            :stroke-width="mode === 'dark' ? '1.8' : '2.2'"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <path
            d="M134 58 L147 84 L140 79 L136 85 L131 61 Z"
            fill="var(--jar-rib)"
            stroke="var(--jar-rib-ol)"
            :stroke-width="mode === 'dark' ? '1.8' : '2.2'"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <path
            d="M127 54 C112 44 98 48 101 58 C104 66 118 63 127 57 Z"
            fill="var(--jar-rib)"
            stroke="var(--jar-rib-ol)"
            :stroke-width="mode === 'dark' ? '1.8' : '2.2'"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <path
            d="M133 54 C148 44 162 48 159 58 C156 66 142 63 133 57 Z"
            fill="var(--jar-rib)"
            stroke="var(--jar-rib-ol)"
            :stroke-width="mode === 'dark' ? '1.8' : '2.2'"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <rect
            x="125"
            y="51"
            width="10"
            height="9"
            rx="3"
            fill="var(--jar-rib)"
            stroke="var(--jar-rib-ol)"
            :stroke-width="mode === 'dark' ? '1.8' : '2.2'"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
        </g>
      </svg>
    </div>
  </component>
</template>
