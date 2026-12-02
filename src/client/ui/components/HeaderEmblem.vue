<script setup lang="ts">
import type { ThemeHeaderEmblem } from "../../../shared/domain/device/device-preferences";

defineProps<{
  emblem: ThemeHeaderEmblem;
}>();
</script>

<template>
  <!-- Tapered Spotted BJD Deer Head Emblem with branching antlers, velvet collar & charm -->
  <svg v-if="emblem === 'antler_star'" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <path
      d="M14.2 11.4 C12.4 8.6 10.6 6.4 9.5 4.8 M11.7 8.4 L14.1 6.8"
      stroke="var(--fawn-antler)"
      stroke-width="2.1"
      stroke-linecap="round"
    />
    <path
      d="M21.8 11.4 C23.6 8.6 25.4 6.4 26.5 4.8 M24.3 8.4 L21.9 6.8"
      stroke="var(--fawn-antler)"
      stroke-width="2.1"
      stroke-linecap="round"
    />
    <path
      d="M11.8 14.6 C7.6 12.6 4.4 13.0 4.2 15.0 C4.0 16.9 7.8 18.8 11.8 17.8 Z"
      fill="var(--fawn-coat)"
      stroke="var(--fawn-line)"
      stroke-width="1.4"
      stroke-linejoin="round"
    />
    <path
      d="M10.4 15.3 C7.8 14.2 6.0 14.5 5.8 15.3 C5.7 16.1 7.8 17.1 10.2 16.7 Z"
      fill="var(--fawn-blush)"
      opacity="0.82"
    />
    <path
      d="M24.2 14.6 C28.4 12.6 31.6 13.0 31.8 15.0 C32.0 16.9 28.2 18.8 24.2 17.8 Z"
      fill="var(--fawn-coat)"
      stroke="var(--fawn-line)"
      stroke-width="1.4"
      stroke-linejoin="round"
    />
    <path
      d="M25.6 15.3 C28.2 14.2 30.0 14.5 30.2 15.3 C30.3 16.1 28.2 17.1 25.8 16.7 Z"
      fill="var(--fawn-blush)"
      opacity="0.82"
    />
    <path
      d="M18 10.8 C23.0 10.8 25.8 14.0 25.2 18.2 C24.7 21.8 21.6 25.8 18 25.8 C14.4 25.8 11.3 21.8 10.8 18.2 C10.2 14.0 13.0 10.8 18 10.8 Z"
      fill="var(--fawn-coat)"
      stroke="var(--fawn-line)"
      stroke-width="1.45"
      stroke-linejoin="round"
    />
    <path
      d="M18 18.4 C20.6 18.4 22.4 20.1 22.0 22.6 C21.5 24.8 19.9 25.8 18 25.8 C16.1 25.8 14.5 24.8 14.0 22.6 C13.6 20.1 15.4 18.4 18 18.4 Z"
      fill="var(--fawn-resin)"
    />
    <ellipse cx="18" cy="13.2" rx="1.65" ry="1.05" fill="var(--fawn-spot)" />
    <ellipse
      cx="14.4"
      cy="14.7"
      rx="1.15"
      ry="0.78"
      transform="rotate(-14 14.4 14.7)"
      fill="var(--fawn-spot)"
    />
    <ellipse
      cx="21.6"
      cy="14.7"
      rx="1.15"
      ry="0.78"
      transform="rotate(14 21.6 14.7)"
      fill="var(--fawn-spot)"
    />
    <ellipse cx="14.4" cy="18.5" rx="1.5" ry="1.75" fill="var(--fawn-eye)" />
    <ellipse cx="21.6" cy="18.5" rx="1.5" ry="1.75" fill="var(--fawn-eye)" />
    <circle cx="13.9" cy="17.8" r="0.62" fill="var(--fawn-resin)" />
    <circle cx="21.1" cy="17.8" r="0.62" fill="var(--fawn-resin)" />
    <ellipse cx="12.2" cy="20.7" rx="1.5" ry="0.88" fill="var(--fawn-blush)" opacity="0.85" />
    <ellipse cx="23.8" cy="20.7" rx="1.5" ry="0.88" fill="var(--fawn-blush)" opacity="0.85" />
    <ellipse cx="18" cy="20.9" rx="1.65" ry="1.15" fill="var(--fawn-eye)" />
    <path
      d="M18 22.1 L18 23.1 M16.4 23.0 Q17.2 23.9 18 23.1 Q18.8 23.9 19.6 23.0"
      stroke="var(--fawn-eye)"
      stroke-width="1.05"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      d="M12.6 26.2 Q18 29.0 23.4 26.2"
      stroke="var(--fawn-collar)"
      stroke-width="2.5"
      stroke-linecap="round"
    />
    <circle
      cx="18"
      cy="28.6"
      r="2.0"
      fill="var(--jar-star-a)"
      stroke="var(--fawn-line)"
      stroke-width="1.2"
    />
  </svg>

  <svg
    v-else
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.85"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="emblem === 'heart'">
      <path
        d="M12 20.2C12 20.2 4.2 15.2 4.2 9.4C4.2 6.7 6.3 4.8 8.8 4.8C10.4 4.8 11.5 5.6 12 6.8C12.5 5.6 13.6 4.8 15.2 4.8C17.7 4.8 19.8 6.7 19.8 9.4C19.8 15.2 12 20.2 12 20.2Z"
        fill="var(--jar-star-b)"
        fill-opacity="0.34"
      />
      <circle cx="8.5" cy="8.4" r="1.1" fill="currentColor" stroke="none" opacity="0.55" />
    </template>

    <template v-else-if="emblem === 'leaf'">
      <path
        d="M19 5C12.5 5 7 8.8 6 15.5C5.8 17 6.8 18.2 8.3 18C15 17 19 11.5 19 5Z"
        fill="currentColor"
        fill-opacity="0.18"
      />
      <path d="M5 19L14.5 9.5" />
      <path d="M10.5 13.5L10.2 10.8" />
      <path d="M12.5 11.5L15.2 11.8" />
    </template>

    <template v-else>
      <path
        d="M11.2 4.2L13.1 9.8L18.8 11.7L13.1 13.6L11.2 19.2L9.3 13.6L3.6 11.7L9.3 9.8Z"
        fill="var(--jar-star-a)"
        fill-opacity="0.45"
      />
      <path d="M18.6 3.6V7.4" />
      <path d="M16.7 5.5H20.5" />
    </template>
  </svg>
</template>
