<script setup lang="ts">
import { computed } from "vue";

type CardTone = "default" | "warning";

const props = withDefaults(
  defineProps<{
    tone?: CardTone;
    compact?: boolean;
  }>(),
  {
    tone: "default",
    compact: false,
  },
);

const TONE_CLASSES: Record<CardTone, string> = {
  default: "border-border bg-surface-card shadow-lg",
  warning: "border-warning-border bg-warning-soft",
};

const cardClasses = computed(() => [
  "rounded-3xl border",
  props.compact ? "p-3" : "p-5",
  TONE_CLASSES[props.tone],
]);
</script>

<template>
  <section data-starjar-card :class="cardClasses">
    <slot />
  </section>
</template>
