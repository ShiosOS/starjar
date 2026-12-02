<script setup lang="ts">
import { computed } from "vue";
import type {
  ThemeHeaderEmblem,
  ThemeMode,
} from "../../../shared/domain/device/device-preferences";

const props = defineProps<{
  emblem: ThemeHeaderEmblem;
  mode: ThemeMode;
}>();

const isDark = computed(() => props.mode === "dark");
const jarVariant = computed<"lottie" | "warm" | "minimal">(() => {
  if (props.emblem === "antler_star") {
    return "lottie";
  }
  if (props.emblem === "heart") {
    return "warm";
  }
  return "minimal";
});
</script>

<template>
  <svg
    viewBox="0 0 92 100"
    fill="none"
    aria-hidden="true"
    class="h-[88px] w-[82px] shrink-0 overflow-visible"
  >
    <!-- Soft ground shadow & ambient glow -->
    <ellipse
      cx="46"
      :cy="isDark ? 95.8 : 95"
      :rx="isDark ? 23 : 25"
      :ry="isDark ? 3.2 : 3.8"
      fill="var(--jar-halo)"
      :opacity="isDark ? 0.34 : 0.62"
    />
    <ellipse
      cx="46"
      cy="59"
      rx="34"
      ry="34"
      fill="var(--jar-halo)"
      :opacity="isDark ? 0.38 : 0.55"
    />

    <!-- Outer floating sparkles -->
    <path
      d="M10 24 L11.5 20.2 L13 24 L16.8 25.5 L13 27 L11.5 30.8 L10 27 L6.2 25.5 Z"
      fill="var(--jar-star-a)"
      stroke="var(--jar-mascot-eye)"
      stroke-width="0.95"
    />
    <path
      d="M81 35 L82.1 32.2 L83.2 35 L86 36.1 L83.2 37.2 L82.1 40 L81 37.2 L78.2 36.1 Z"
      fill="var(--jar-star-b)"
      stroke="var(--jar-mascot-eye)"
      stroke-width="0.9"
    />
    <circle cx="79" cy="20" r="2.2" fill="var(--jar-star-a)" />
    <template v-if="isDark">
      <circle cx="15" cy="42" r="1.9" fill="var(--jar-star-a)" opacity="0.92" />
      <circle cx="82" cy="54" r="1.7" fill="var(--jar-star-c)" opacity="0.88" />
    </template>

    <!-- =================================================================
         VARIANT 1: LOTTIE — Antler-Crowned Bell Jar + Laying BJD Spotted Deer
         ================================================================= -->
    <template v-if="jarVariant === 'lottie'">
      <!-- Glass bell dome body -->
      <path
        d="M36 33 L56 33 C59 38 74 47 74 66 C74 84 62 93 46 93 C30 93 18 84 18 66 C18 47 33 38 36 33 Z"
        fill="var(--jar-glass)"
        stroke="var(--jar-outline)"
        stroke-width="2.25"
        stroke-linejoin="round"
      />
      <!-- Soft warm lower glass wash -->
      <path
        d="M21 67 C21 82 32 91 46 91 C60 91 71 82 71 67 C63 72 54 74 46 74 C38 74 29 72 21 67 Z"
        fill="var(--jar-liquid-hi)"
        :opacity="isDark ? 0.34 : 0.42"
      />

      <!-- Two floating stars in open upper-right sky clear of deer & glass curve -->
      <path
        d="M59.8 46.2 L61.1 49.0 L64.1 49.4 L61.9 51.5 L62.5 54.4 L59.8 53.0 L57.1 54.4 L57.7 51.5 L55.5 49.4 L58.5 49.0 Z"
        fill="var(--jar-star-a)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="0.9"
        stroke-linejoin="round"
      />
      <path
        d="M66.2 55.0 L67.0 56.7 L68.8 56.9 L67.5 58.2 L67.8 60.0 L66.2 59.1 L64.6 60.0 L64.9 58.2 L63.6 56.9 L65.4 56.7 Z"
        fill="var(--jar-star-b)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="0.8"
        stroke-linejoin="round"
      />

      <!-- Laying-down Matte-Resin BJD Spotted Deer with flush joint seam lines -->
      <g transform="translate(46.0 70.8) scale(1.07) translate(-44.5 -68.5)">
        <ellipse
          v-if="isDark"
          cx="46"
          cy="72"
          rx="24.5"
          ry="18.5"
          fill="var(--fawn-resin)"
          opacity="0.30"
        />

        <!-- Soft Plush Velvet Cushion -->
        <path
          d="M23.8 84.4 C23.8 79.4 33.2 77.6 46.2 77.6 C59.2 77.6 68.4 79.4 68.4 84.4 C68.4 88.8 58.8 90.6 46.2 90.6 C33.6 90.6 23.8 88.8 23.8 84.4 Z"
          fill="var(--fawn-cushion)"
          stroke="var(--fawn-line)"
          stroke-width="1.15"
        />
        <path
          d="M27.4 83.2 C32.6 80.5 40.0 79.7 46.2 79.7 C52.4 79.7 59.8 80.5 64.8 83.2"
          stroke="var(--fawn-cushion-hi)"
          stroke-width="1.55"
          stroke-linecap="round"
        />

        <!-- Perky Fluffy Cream Fawn Tail -->
        <path
          d="M60.6 74.0 C65.2 71.8 66.8 68.6 65.4 67.0 C63.8 65.6 60.2 68.0 59.2 71.6 Z"
          fill="var(--fawn-resin)"
          stroke="var(--fawn-line)"
          stroke-width="1.05"
          stroke-linejoin="round"
        />
        <path
          d="M61.6 71.6 C63.2 69.8 64.4 68.8 64.8 68.8"
          stroke="var(--fawn-coat)"
          stroke-width="1.35"
          stroke-linecap="round"
        />

        <!-- Smooth Matte-Resin Laying BJD Deer Body -->
        <path
          d="M32.6 74.6 C32.4 69.8 37.8 68.2 44.4 69.2 C50.8 67.8 59.6 68.6 62.4 74.4 C64.2 78.2 60.8 83.2 53.6 83.4 L39.2 83.2 C34.8 83.0 32.8 79.2 32.6 74.6 Z"
          fill="var(--fawn-coat)"
          stroke="var(--fawn-line)"
          stroke-width="1.18"
          stroke-linejoin="round"
        />
        <path
          d="M33.6 74.6 C34.2 79.4 37.8 82.0 43.2 82.2 L55.4 82.2 C58.4 81.8 60.4 80.2 61.0 78.6 C56.8 80.6 49.4 81.0 43.8 80.2 C39.4 79.4 36.2 77.2 34.8 73.2 Z"
          fill="var(--fawn-resin)"
          opacity="0.93"
        />

        <!-- Flush Sculpted Double-Joint BJD Waist Parting Seams -->
        <path
          d="M44.8 69.3 C43.0 73.2 43.0 78.2 45.0 82.7"
          stroke="var(--fawn-seam)"
          stroke-width="1.15"
          stroke-linecap="round"
        />
        <path
          d="M46.0 69.4 C44.2 73.2 44.2 78.2 46.1 82.6"
          stroke="var(--fawn-seam-hi)"
          stroke-width="0.65"
          stroke-linecap="round"
          opacity="0.62"
        />
        <path
          d="M47.8 69.2 C46.4 73.2 46.4 78.2 48.0 82.7"
          stroke="var(--fawn-seam)"
          stroke-width="0.82"
          stroke-linecap="round"
          opacity="0.76"
        />

        <!-- Organic Spotted Fawn Coat Ovals -->
        <ellipse
          cx="51.2"
          cy="71.3"
          rx="2.35"
          ry="1.48"
          transform="rotate(-10 51.2 71.3)"
          fill="var(--fawn-spot)"
        />
        <ellipse
          cx="56.2"
          cy="71.6"
          rx="1.95"
          ry="1.24"
          transform="rotate(12 56.2 71.6)"
          fill="var(--fawn-spot)"
        />
        <ellipse cx="53.8" cy="74.4" rx="1.55" ry="1.02" fill="var(--fawn-spot)" />
        <ellipse cx="59.0" cy="74.4" rx="1.38" ry="0.90" fill="var(--fawn-spot)" />
        <ellipse
          cx="40.2"
          cy="71.4"
          rx="1.55"
          ry="1.0"
          transform="rotate(-14 40.2 71.4)"
          fill="var(--fawn-spot)"
        />
        <ellipse cx="42.4" cy="73.8" rx="1.15" ry="0.76" fill="var(--fawn-spot)" />

        <!-- Tucked Sculpted Hind Leg + Flush BJD Hip & Hock Seam Lines + Blushing -->
        <path
          d="M51.8 76.2 C55.4 74.6 60.4 76.4 60.6 80.2 C60.8 83.2 57.6 84.4 53.0 84.4 L48.2 83.8 C47.6 82.4 48.4 80.6 50.6 80.4 L55.4 80.0 C54.2 78.8 52.8 77.6 51.8 76.2 Z"
          fill="var(--fawn-coat-mid)"
          stroke="var(--fawn-line)"
          stroke-width="1.12"
          stroke-linejoin="round"
        />
        <path
          d="M56.2 80.4 L50.4 80.8 C48.8 81.0 48.2 82.4 48.8 83.5 L54.6 83.9 C56.8 83.8 58.6 82.8 58.6 81.4 Z"
          fill="var(--fawn-resin)"
          opacity="0.88"
        />
        <ellipse cx="57.2" cy="81.8" rx="2.0" ry="1.3" fill="var(--fawn-blush)" opacity="0.34" />
        <path
          d="M51.6 76.2 C54.4 75.2 57.6 76.2 59.0 78.6"
          stroke="var(--fawn-seam)"
          stroke-width="1.1"
          stroke-linecap="round"
        />
        <path
          d="M56.8 79.6 C58.6 80.4 59.2 82.2 57.8 83.6"
          stroke="var(--fawn-seam)"
          stroke-width="1.05"
          stroke-linecap="round"
        />
        <path
          d="M55.4 80.2 C56.8 81.0 57.2 82.4 56.0 83.8"
          stroke="var(--fawn-seam)"
          stroke-width="0.78"
          stroke-linecap="round"
          opacity="0.76"
        />
        <path
          d="M48.6 81.2 L46.2 82.0 L46.8 84.4 L49.4 83.8 Z"
          fill="var(--fawn-hoof)"
          stroke="var(--fawn-line)"
          stroke-width="0.65"
          stroke-linejoin="round"
        />

        <!-- Tucked Sculpted Front Leg + Flush BJD Shoulder & Folded Wrist Seams + Blushing -->
        <path
          d="M37.4 75.0 C34.2 75.6 30.0 78.2 29.0 81.4 C28.6 82.8 29.8 84.2 32.0 84.2 L38.8 83.8 C40.4 83.6 40.6 81.4 38.8 81.0 L33.6 80.8 C34.8 79.4 37.0 78.4 39.2 77.6 C39.4 76.2 38.6 75.0 37.4 75.0 Z"
          fill="var(--fawn-coat)"
          stroke="var(--fawn-line)"
          stroke-width="1.12"
          stroke-linejoin="round"
        />
        <path
          d="M32.4 80.4 C30.4 80.8 29.4 81.8 29.8 83.0 C30.2 83.6 31.4 83.8 32.6 83.8 L38.4 83.4 C39.4 83.2 39.4 81.8 38.2 81.4 L33.0 81.2 Z"
          fill="var(--fawn-resin)"
          opacity="0.94"
        />
        <ellipse cx="31.8" cy="81.6" rx="2.1" ry="1.35" fill="var(--fawn-blush)" opacity="0.38" />
        <path
          d="M34.6 76.4 C36.2 74.8 38.4 75.2 39.6 77.2"
          stroke="var(--fawn-seam)"
          stroke-width="1.1"
          stroke-linecap="round"
        />
        <path
          d="M30.4 79.6 C32.4 79.8 33.4 81.6 32.2 83.8"
          stroke="var(--fawn-seam)"
          stroke-width="1.08"
          stroke-linecap="round"
        />
        <path
          d="M33.2 80.4 C34.2 81.4 34.4 82.8 33.8 83.8"
          stroke="var(--fawn-seam)"
          stroke-width="0.78"
          stroke-linecap="round"
          opacity="0.76"
        />
        <path
          d="M38.2 81.2 L40.8 81.4 L40.4 83.9 L37.8 83.8 Z"
          fill="var(--fawn-hoof)"
          stroke="var(--fawn-line)"
          stroke-width="0.65"
          stroke-linejoin="round"
        />

        <!-- Graceful S-Curved BJD Neck + Neck-Socket Cut + Satin Ribbon Collar -->
        <path
          d="M33.2 73.0 C31.4 69.2 31.8 64.0 33.6 60.4 L39.0 61.6 C38.0 65.4 38.8 68.6 41.2 70.6 Z"
          fill="var(--fawn-coat)"
          stroke="var(--fawn-line)"
          stroke-width="1.15"
          stroke-linejoin="round"
        />
        <path
          d="M33.4 71.6 C32.6 68.6 32.8 65.2 34.0 61.8 L36.0 62.2 C35.2 65.4 35.6 68.4 36.8 70.8 Z"
          fill="var(--fawn-resin)"
          opacity="0.9"
        />
        <path
          d="M32.6 62.4 Q35.8 64.2 39.0 62.8"
          stroke="var(--fawn-seam)"
          stroke-width="1.1"
          stroke-linecap="round"
        />
        <path
          d="M33.0 63.4 Q35.8 64.9 38.6 63.7"
          stroke="var(--fawn-seam-hi)"
          stroke-width="0.6"
          stroke-linecap="round"
          opacity="0.62"
        />
        <path
          d="M31.8 67.2 Q35.6 69.2 39.2 67.6"
          stroke="var(--fawn-collar)"
          stroke-width="2.4"
          stroke-linecap="round"
        />
        <circle
          cx="34.2"
          cy="69.2"
          r="1.5"
          fill="var(--jar-star-a)"
          stroke="var(--fawn-line)"
          stroke-width="0.72"
        />

        <!-- Leafy Velvety Ears + Delicate Branched Antlers -->
        <path
          d="M32.4 50.8 C29.0 46.2 24.8 44.8 24.0 46.8 C23.4 48.6 26.8 52.2 30.8 52.6 Z"
          fill="var(--fawn-coat)"
          stroke="var(--fawn-line)"
          stroke-width="1.1"
          stroke-linejoin="round"
        />
        <path
          d="M30.4 51.0 C28.2 48.4 26.2 47.4 25.8 48.1 C25.4 48.8 27.4 50.8 29.8 51.4 Z"
          fill="var(--fawn-blush)"
          opacity="0.78"
        />
        <path
          d="M33.4 50.2 C32.0 47.0 30.6 44.8 29.6 43.8 M31.6 46.8 L33.6 45.2"
          stroke="var(--fawn-antler)"
          stroke-width="1.45"
          stroke-linecap="round"
        />
        <path
          d="M37.4 50.0 C38.8 46.8 40.4 44.8 41.6 43.8 M39.2 46.8 L37.2 45.2"
          stroke="var(--fawn-antler)"
          stroke-width="1.45"
          stroke-linecap="round"
        />

        <!-- Sweet 3/4 Matte-Resin BJD Fawn Head -->
        <path
          d="M40.8 55.2 C40.8 50.4 36.8 48.2 32.0 49.6 C28.6 50.6 27.0 53.6 24.2 55.6 C22.4 56.9 22.6 59.8 24.8 60.8 C27.4 62.0 31.2 62.0 34.4 61.6 C38.6 61.2 41.0 58.6 40.8 55.2 Z"
          fill="var(--fawn-coat)"
          stroke="var(--fawn-line)"
          stroke-width="1.18"
          stroke-linejoin="round"
        />
        <path
          d="M30.2 56.8 C27.4 56.4 25.2 56.8 24.0 57.8 C23.2 58.6 23.6 60.0 25.0 60.5 C27.6 61.4 31.2 61.2 34.2 60.8 C34.4 58.6 32.6 57.2 30.2 56.8 Z"
          fill="var(--fawn-resin)"
        />
        <ellipse cx="34.6" cy="51.4" rx="1.55" ry="0.96" fill="var(--fawn-spot)" />
        <ellipse cx="37.8" cy="52.8" rx="1.2" ry="0.78" fill="var(--fawn-spot)" />
        <ellipse cx="31.2" cy="55.8" rx="2.5" ry="2.85" fill="var(--fawn-eye)" />
        <path
          d="M33.3 54.3 Q34.9 53.7 35.8 54.7 M33.0 57.0 L34.2 57.5"
          stroke="var(--fawn-eye)"
          stroke-width="1.0"
          stroke-linecap="round"
        />
        <ellipse cx="31.2" cy="57.4" rx="1.4" ry="0.72" fill="var(--jar-star-c)" opacity="0.9" />
        <circle cx="30.2" cy="54.6" r="1.05" fill="var(--fawn-resin)" />
        <circle cx="32.1" cy="56.7" r="0.5" fill="var(--fawn-resin)" />
        <ellipse cx="34.8" cy="58.6" rx="2.45" ry="1.35" fill="var(--fawn-blush)" opacity="0.86" />
        <ellipse
          cx="23.9"
          cy="57.2"
          rx="1.45"
          ry="1.05"
          transform="rotate(-14 23.9 57.2)"
          fill="var(--fawn-eye)"
        />
        <circle cx="23.5" cy="56.8" r="0.4" fill="var(--fawn-resin)" opacity="0.8" />
        <path
          d="M25.0 59.2 Q26.8 60.4 28.6 59.3"
          stroke="var(--fawn-eye)"
          stroke-width="1.0"
          stroke-linecap="round"
        />

        <!-- Near Leafy Ear -->
        <path
          d="M38.2 51.2 C42.4 47.0 47.2 46.6 48.0 48.8 C48.6 50.8 44.0 54.6 39.0 53.8 Z"
          fill="var(--fawn-coat)"
          stroke="var(--fawn-line)"
          stroke-width="1.12"
          stroke-linejoin="round"
        />
        <path
          d="M39.8 52.0 C42.6 49.6 45.2 49.0 45.8 50.0 C46.2 50.8 43.2 52.8 40.4 52.6 Z"
          fill="var(--fawn-blush)"
          opacity="0.86"
        />
      </g>

      <!-- Bell jar glass specular highlight -->
      <path
        d="M25 56 C23 64 24 75 29 82"
        stroke="var(--jar-rim-glow)"
        stroke-width="3.2"
        stroke-linecap="round"
        opacity="0.72"
      />

      <!-- Petite antlered stopper finial & velvet ribbon bow -->
      <path
        d="M41.2 21.8 C36.2 19.6 32.0 16.4 29.2 11.4 M34.6 17.8 L28.2 16.6 M32.0 14.8 L35.2 11.2"
        stroke="var(--jar-outline)"
        stroke-width="2.0"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M50.8 21.8 C55.8 19.6 60.0 16.4 62.8 11.4 M57.4 17.8 L63.8 16.6 M60.0 14.8 L56.8 11.2"
        stroke="var(--jar-outline)"
        stroke-width="2.0"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <circle
        cx="29.2"
        cy="11.4"
        r="1.4"
        fill="var(--jar-star-a)"
        stroke="var(--jar-outline)"
        stroke-width="0.9"
      />
      <circle
        cx="62.8"
        cy="11.4"
        r="1.4"
        fill="var(--jar-star-a)"
        stroke="var(--jar-outline)"
        stroke-width="0.9"
      />
      <circle
        cx="46"
        cy="20.6"
        r="5.6"
        fill="var(--jar-cap)"
        stroke="var(--jar-outline)"
        stroke-width="2.1"
      />
      <path d="M40.8 21.3 Q46 19.0 51.2 21.3" stroke="var(--jar-outline)" stroke-width="1.25" />
      <rect
        x="33"
        y="26.5"
        width="26"
        height="6.8"
        rx="3.4"
        fill="var(--jar-cap)"
        stroke="var(--jar-outline)"
        stroke-width="2.1"
      />
      <path
        d="M35.5 34.4 C31 32.8 31 39.2 35.8 37.8 L46 36.2 L56.2 37.8 C61 39.2 61 32.8 56.5 34.4 L46 35.4 Z"
        fill="var(--fawn-collar)"
        stroke="var(--jar-outline)"
        stroke-width="1.65"
        stroke-linejoin="round"
      />
      <circle
        cx="46"
        cy="36.1"
        r="2.6"
        fill="var(--jar-cap)"
        stroke="var(--jar-outline)"
        stroke-width="1.5"
      />
    </template>

    <!-- =================================================================
         VARIANT 2: WARM — Cozy Jam Star Jar with Happy Cat-Smile Star Mascot
         ================================================================= -->
    <template v-else-if="jarVariant === 'warm'">
      <path
        d="M33 27 L59 27 L60 33 C69 36 74 44 74 56 L74 79 C74 88 67 93 57 93 L35 93 C25 93 18 88 18 79 L18 56 C18 44 23 36 32 33 Z"
        fill="var(--jar-glass)"
        stroke="var(--jar-outline)"
        stroke-width="2.3"
        stroke-linejoin="round"
      />
      <path
        d="M21 61 C28 57 38 62 46 60 C55 58 65 58 71 61 L71 79 C71 86 65 90 56 90 L36 90 C27 90 21 86 21 79 Z"
        fill="var(--jar-liquid-hi)"
        opacity="0.52"
      />
      <!-- Cozy jam-jar stars & ruby hearts -->
      <path
        d="M26 74.5 L28.8 80.5 L35.4 81.3 L30.5 85.8 L31.8 92.3 L26 89.1 L20.2 92.3 L21.5 85.8 L16.6 81.3 L23.2 80.5 Z"
        fill="var(--jar-star-a)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.2"
        stroke-linejoin="round"
        transform="scale(0.84) translate(6 14)"
      />
      <path
        d="M62 55 C62 55 57.6 52.1 57.6 49.4 C57.6 47.8 58.9 46.8 60.2 46.8 C61 46.8 61.6 47.3 62 48 C62.4 47.3 63 46.8 63.8 46.8 C65.1 46.8 66.4 47.8 66.4 49.4 C66.4 52.1 62 55 62 55 Z"
        fill="var(--jar-star-b)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.15"
      />
      <circle
        cx="31"
        cy="51"
        r="4.2"
        fill="var(--jar-star-c)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.1"
      />
      <circle
        cx="62"
        cy="82"
        r="4.8"
        fill="var(--jar-star-a)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.15"
      />

      <!-- Hero Happy Cat-Smile Star Mascot -->
      <path
        d="M45 48.2 L50.1 58.7 L61.7 60.4 L53.3 68.5 L55.3 80.1 L45 74.6 L34.7 80.1 L36.7 68.5 L28.3 60.4 L39.9 58.7 Z"
        fill="var(--jar-mascot)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.55"
        stroke-linejoin="round"
      />
      <ellipse cx="36.6" cy="68.6" rx="2.8" ry="1.7" fill="var(--jar-blush)" opacity="0.88" />
      <ellipse cx="53.4" cy="68.6" rx="2.8" ry="1.7" fill="var(--jar-blush)" opacity="0.88" />
      <path
        d="M37.8 66.1 Q40 63.1 42.2 66.1 M47.8 66.1 Q50 63.1 52.2 66.1"
        stroke="var(--jar-mascot-eye)"
        stroke-width="2"
        stroke-linecap="round"
      />
      <path
        d="M41.2 68.1 Q43.2 70.5 45 68.4 Q46.8 70.5 48.8 68.1"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-linejoin="round"
      />

      <!-- Glass sheen + gingham jam lid & ribbon -->
      <path
        d="M24 48 L24 76"
        stroke="var(--jar-rim-glow)"
        stroke-width="3.2"
        stroke-linecap="round"
        opacity="0.72"
      />
      <path
        d="M27 24 C27 17 34 14 46 14 C58 14 65 17 65 24 L67 30 C63 32 58 29 53 31 C49 32 43 32 39 31 C34 29 29 32 25 30 Z"
        fill="var(--jar-cap)"
        stroke="var(--jar-outline)"
        stroke-width="2.15"
        stroke-linejoin="round"
      />
      <path
        d="M31 32.5 Q46 35.5 61 32.5"
        stroke="var(--jar-ribbon)"
        stroke-width="3.2"
        stroke-linecap="round"
      />
      <circle
        cx="46"
        cy="34.2"
        r="2.8"
        fill="var(--jar-ribbon)"
        stroke="var(--jar-outline)"
        stroke-width="1.4"
      />
    </template>

    <!-- =================================================================
         VARIANT 3: MINIMAL — Japanese Glass Milk Bottle + Winking Star Mascot
         ================================================================= -->
    <template v-else>
      <path
        d="M36 25 L56 25 L57 34 C65 40 71 49 71 60 L71 80 C71 88 65 93 56 93 L36 93 C27 93 21 88 21 80 L21 60 C21 49 27 40 35 34 Z"
        fill="var(--jar-glass)"
        stroke="var(--jar-outline)"
        stroke-width="2.3"
        stroke-linejoin="round"
      />
      <path
        d="M24 63 C31 59 40 64 48 61 C56 59 63 60 68 63 L68 80 C68 86 63 90 55 90 L37 90 C29 90 24 86 24 80 Z"
        fill="var(--jar-liquid-hi)"
        opacity="0.48"
      />
      <!-- Dreamy cloud puff & accent stars -->
      <path
        d="M27 54.5h11a3.2 3.2 0 0 0 .3-6.4 4.2 4.2 0 0 0-8-1 3.1 3.1 0 0 0-3.3 7.4Z"
        fill="var(--jar-mascot)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.15"
        stroke-linejoin="round"
      />
      <circle
        cx="62"
        cy="50"
        r="3.4"
        fill="var(--jar-star-c)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.1"
      />
      <circle
        cx="30"
        cy="83"
        r="4.4"
        fill="var(--jar-star-b)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.15"
      />
      <circle
        cx="63"
        cy="83"
        r="4.2"
        fill="var(--jar-star-a)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.15"
      />

      <!-- Hero Winking Star Mascot -->
      <path
        d="M47 46.2 L52.1 56.7 L63.7 58.4 L55.3 66.5 L57.3 78.1 L47 72.6 L36.7 78.1 L38.7 66.5 L30.3 58.4 L41.9 56.7 Z"
        fill="var(--jar-mascot)"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.55"
        stroke-linejoin="round"
      />
      <ellipse cx="38.6" cy="66.6" rx="2.8" ry="1.7" fill="var(--jar-blush)" opacity="0.88" />
      <ellipse cx="55.4" cy="66.6" rx="2.8" ry="1.7" fill="var(--jar-blush)" opacity="0.88" />
      <circle cx="41.8" cy="63.4" r="2.2" fill="var(--jar-mascot-eye)" />
      <circle cx="41.1" cy="62.5" r="0.85" fill="var(--jar-mascot)" />
      <path
        d="M49.2 62.6 L53.6 63.9 L49.4 65.2"
        stroke="var(--jar-mascot-eye)"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M43.8 66.2 Q47 69.2 50.2 66.2"
        stroke="var(--jar-mascot-eye)"
        stroke-width="1.75"
        stroke-linecap="round"
      />

      <!-- Glass highlight & milk-bottle cap -->
      <path
        d="M27 56 L27 78"
        stroke="var(--jar-rim-glow)"
        stroke-width="3.2"
        stroke-linecap="round"
        opacity="0.72"
      />
      <rect
        x="33"
        y="18"
        width="26"
        height="8"
        rx="4"
        fill="var(--jar-cap)"
        stroke="var(--jar-outline)"
        stroke-width="2.15"
      />
      <path
        d="M35 32 Q46 35 57 32"
        stroke="var(--jar-ribbon)"
        stroke-width="3.0"
        stroke-linecap="round"
      />
    </template>
  </svg>
</template>
