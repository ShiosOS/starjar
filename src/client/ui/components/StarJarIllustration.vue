<script setup lang="ts">
import { computed, ref } from "vue";
import type {
  ThemeHeaderEmblem,
  ThemeMode,
} from "../../../shared/domain/device/device-preferences";
import { assertNever } from "../../../shared/domain/shared/exhaustive";
import type { BalanceChangeMotion } from "../../application/controller-types";
import jarLeafDarkUrl from "../assets/jars/jar-leaf-dark.webp";
import jarLeafLightUrl from "../assets/jars/jar-leaf-light.webp";
import jarLottieDarkUrl from "../assets/jars/jar-lottie-dark.webp";
import jarLottieLightUrl from "../assets/jars/jar-lottie-light.webp";
import jarMinimalDarkUrl from "../assets/jars/jar-minimal-dark.webp";
import jarMinimalLightUrl from "../assets/jars/jar-minimal-light.webp";
import jarWarmDarkUrl from "../assets/jars/jar-warm-dark.webp";
import jarWarmLightUrl from "../assets/jars/jar-warm-light.webp";

const props = withDefaults(
  defineProps<{
    emblem: ThemeHeaderEmblem;
    mode: ThemeMode;
    balanceChange?: BalanceChangeMotion | null;
  }>(),
  {
    balanceChange: null,
  },
);

const tapNonce = ref(0);
const tapBalanceNonce = ref(0);

function resolveJarSrc(emblem: ThemeHeaderEmblem, mode: ThemeMode): string {
  const isDark = mode === "dark";
  switch (emblem) {
    case "star":
      return isDark ? jarMinimalDarkUrl : jarMinimalLightUrl;
    case "heart":
      return isDark ? jarWarmDarkUrl : jarWarmLightUrl;
    case "antler_star":
      return isDark ? jarLottieDarkUrl : jarLottieLightUrl;
    case "leaf":
      return isDark ? jarLeafDarkUrl : jarLeafLightUrl;
    default:
      return assertNever(emblem, "Unhandled theme header emblem");
  }
}

const jarSrc = computed(() => resolveJarSrc(props.emblem, props.mode));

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

function handleTap(): void {
  tapBalanceNonce.value = props.balanceChange?.nonce ?? 0;
  tapNonce.value += 1;
}
</script>

<template>
  <button
    type="button"
    aria-label="Tap jar"
    class="relative flex h-28 w-28 shrink-0 items-center justify-center rounded-lg bg-transparent p-0 transition-opacity focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
    @click="handleTap"
  >
    <div :key="jarMotion.key" :class="['relative h-full w-full', jarMotion.className]">
      <img
        :src="jarSrc"
        alt=""
        width="320"
        height="320"
        class="h-full w-full object-contain select-none"
        draggable="false"
      />
    </div>

    <div
      v-if="balanceChange?.direction === 'up'"
      :key="balanceChange.nonce"
      aria-hidden="true"
      class="pointer-events-none absolute inset-x-0 -top-2 flex items-start justify-center"
    >
      <svg viewBox="0 0 64 36" fill="none" class="h-9 w-16 overflow-visible">
        <g v-if="emblem === 'heart'" class="text-accent">
          <path
            class="sj-drop-token-1"
            d="M22 14C22 14 18 11.2 18 8.8C18 7.5 19 6.6 20.2 6.6C21 6.6 21.6 7 22 7.7C22.4 7 23 6.6 23.8 6.6C25 6.6 26 7.5 26 8.8C26 11.2 22 14 22 14Z"
            fill="currentColor"
          />
          <path
            class="sj-drop-token-2"
            d="M34 11C34 11 31 8.8 31 6.9C31 5.9 31.8 5.2 32.7 5.2C33.3 5.2 33.7 5.5 34 6.1C34.3 5.5 34.7 5.2 35.3 5.2C36.2 5.2 37 5.9 37 6.9C37 8.8 34 11 34 11Z"
            fill="var(--warning)"
          />
          <circle class="sj-drop-token-3" cx="43" cy="11" r="2.2" fill="currentColor" />
        </g>
        <g v-else-if="emblem === 'leaf'" class="text-positive">
          <path
            class="sj-drop-token-1"
            d="M24 7C20.5 7 18 9.2 18 12.2C21.5 12.2 24 10 24 7Z"
            fill="currentColor"
          />
          <path
            class="sj-drop-token-2"
            d="M34 4L35.2 7.1L38.4 7.3L35.9 9.3L36.7 12.5L34 10.7L31.3 12.5L32.1 9.3L29.6 7.3L32.8 7.1Z"
            fill="var(--warning)"
          />
          <circle class="sj-drop-token-3" cx="43" cy="10" r="2.2" fill="currentColor" />
        </g>
        <g v-else-if="emblem === 'antler_star'" class="text-accent">
          <path
            class="sj-drop-token-1"
            d="M23 5V12M19.5 8.5H26.5"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
          <circle class="sj-drop-token-2" cx="34" cy="7" r="2.2" fill="var(--warning)" />
          <circle class="sj-drop-token-3" cx="42" cy="10" r="1.8" fill="currentColor" />
        </g>
        <g v-else>
          <path
            class="sj-drop-token-1"
            d="M22 4.5L23.1 7.4L26.2 7.6L23.8 9.5L24.6 12.5L22 10.8L19.4 12.5L20.2 9.5L17.8 7.6L20.9 7.4Z"
            fill="var(--warning)"
          />
          <path
            class="sj-drop-token-2"
            d="M34 3.5L34.9 6L37.5 6.2L35.5 7.8L36.1 10.3L34 8.9L31.9 10.3L32.5 7.8L30.5 6.2L33.1 6Z"
            fill="var(--accent)"
          />
          <circle class="sj-drop-token-3" cx="43" cy="9.5" r="2" fill="var(--warning)" />
        </g>
      </svg>
    </div>
  </button>
</template>
