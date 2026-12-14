<script setup lang="ts">
import type { ThemeHeaderEmblem } from "../../../shared/domain/device/device-preferences";

defineProps<{
  emblem: ThemeHeaderEmblem;
}>();
</script>

<template>
  <svg
    v-if="emblem === 'antler_star'"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <circle cx="10" cy="10" r="8" stroke-width="1.35" />
    <path d="M7.8 9.2C6.8 7.2 5.9 5.8 5.2 4.8M6.6 7.4L7.9 6.2" stroke-width="1.2" />
    <path d="M12.2 9.2C13.2 7.2 14.1 5.8 14.8 4.8M13.4 7.4L12.1 6.2" stroke-width="1.2" />
    <path
      d="M10 9.4C11.9 9.4 13.1 10.7 12.8 12.6C12.6 14 11.4 15.2 10 15.2C8.6 15.2 7.4 14 7.2 12.6C6.9 10.7 8.1 9.4 10 9.4Z"
      stroke-width="1.25"
    />
    <circle cx="10" cy="13.2" r="0.7" fill="currentColor" stroke="none" />
  </svg>

  <svg
    v-else-if="emblem === 'heart'"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <rect x="2.2" y="2.2" width="15.6" height="15.6" rx="2.5" stroke-width="1.35" />
    <path
      d="M10 14.3C10 14.3 5.5 11.1 5.5 8.2C5.5 6.8 6.6 5.8 7.9 5.8C8.8 5.8 9.6 6.3 10 7.1C10.4 6.3 11.2 5.8 12.1 5.8C13.4 5.8 14.5 6.8 14.5 8.2C14.5 11.1 10 14.3 10 14.3Z"
      stroke-width="1.35"
    />
  </svg>

  <svg
    v-else-if="emblem === 'leaf'"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <rect x="2.2" y="2.2" width="15.6" height="15.6" rx="2.5" stroke-width="1.35" />
    <path
      d="M14.2 5.8C9.8 5.8 6.3 8.3 5.8 12.9C5.7 13.7 6.3 14.3 7.1 14.2C11.7 13.7 14.2 10.2 14.2 5.8Z"
      stroke-width="1.3"
    />
    <path d="M5.5 14.5L11.8 8.2" stroke-width="1.25" />
  </svg>

  <svg
    v-else
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <rect x="2.2" y="2.2" width="15.6" height="15.6" rx="2.5" stroke-width="1.35" />
    <path d="M10 4.8V15.2M4.8 10H15.2M6.5 6.5L13.5 13.5M13.5 6.5L6.5 13.5" stroke-width="1.3" />
    <circle cx="10" cy="10" r="1.4" fill="currentColor" stroke="none" />
  </svg>
</template>
