<script setup lang="ts">
import type { ThemeHeaderEmblem } from "../../../shared/domain/device/device-preferences";

defineProps<{
  emblem: ThemeHeaderEmblem;
}>();
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="emblem === 'antler_star'">
      <path d="M8.5 19.5C5.8 16.8 4.4 12.8 5 6.5" />
      <path d="M6.2 15.2L3.2 13.4" />
      <path d="M5.1 11.8L7.2 10.6" />
      <path d="M5 8.8L3.2 5.8" />
      <path d="M15.5 19.5C18.2 16.8 19.6 12.8 19 6.5" />
      <path d="M17.8 15.2L20.8 13.4" />
      <path d="M18.9 11.8L16.8 10.6" />
      <path d="M19 8.8L20.8 5.8" />
      <path
        d="M12 5.75L12.95 8.55L15.75 9.5L12.95 10.45L12 13.25L11.05 10.45L8.25 9.5L11.05 8.55Z"
        stroke-width="1.4"
        fill="currentColor"
        fill-opacity="0.22"
      />
      <circle cx="12" cy="16.5" r="0.9" fill="currentColor" stroke="none" />
    </template>

    <template v-else-if="emblem === 'heart'">
      <path
        d="M12 20C12 20 4.5 15.2 4.5 9.4C4.5 6.8 6.5 5 8.9 5C10.4 5 11.5 5.8 12 6.9C12.5 5.8 13.6 5 15.1 5C17.5 5 19.5 6.8 19.5 9.4C19.5 15.2 12 20 12 20Z"
        fill="currentColor"
        fill-opacity="0.18"
      />
    </template>

    <template v-else-if="emblem === 'leaf'">
      <path
        d="M19 5C12.5 5 7 8.8 6 15.5C5.8 17 6.8 18.2 8.3 18C15 17 19 11.5 19 5Z"
        fill="currentColor"
        fill-opacity="0.16"
      />
      <path d="M5 19L14.5 9.5" />
      <path d="M10.5 13.5L10.2 10.8" />
      <path d="M12.5 11.5L15.2 11.8" />
    </template>

    <template v-else>
      <path
        d="M11 4.5L12.9 10.6L19 12.5L12.9 14.4L11 20.5L9.1 14.4L3 12.5L9.1 10.6Z"
        fill="currentColor"
        fill-opacity="0.16"
      />
      <path d="M18.5 3.5V7.5" />
      <path d="M16.5 5.5H20.5" />
    </template>
  </svg>
</template>
