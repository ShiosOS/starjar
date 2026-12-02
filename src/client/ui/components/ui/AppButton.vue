<script setup lang="ts">
import { computed } from "vue";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant;
    size?: ButtonSize;
    block?: boolean;
    disabled?: boolean;
    type?: "button" | "submit" | "reset";
  }>(),
  {
    variant: "primary",
    size: "md",
    block: false,
    disabled: false,
    type: "button",
  },
);

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-ink hover:opacity-95",
  secondary: "bg-surface-muted text-ink hover:opacity-90",
  ghost: "bg-transparent text-ink-muted hover:text-ink",
  danger: "bg-danger text-accent-ink hover:opacity-95",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "rounded-xl px-3 py-1.5 text-xs",
  md: "rounded-2xl px-4 py-3 text-sm",
};

const buttonClasses = computed(() => [
  "inline-flex items-center justify-center whitespace-nowrap font-semibold transition active:scale-98 disabled:opacity-60",
  VARIANT_CLASSES[props.variant],
  SIZE_CLASSES[props.size],
  props.block ? "w-full" : "",
]);
</script>

<template>
  <button :type="type" :disabled="disabled" :data-starjar-btn="variant" :class="buttonClasses">
    <slot />
  </button>
</template>
