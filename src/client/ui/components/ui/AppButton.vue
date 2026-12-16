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
  primary: "bg-accent text-accent-ink shadow-xs hover:opacity-90",
  secondary: "border border-border bg-surface-card text-ink hover:bg-surface-muted",
  ghost: "bg-transparent text-ink-muted hover:bg-surface-muted/70 hover:text-ink",
  danger: "bg-danger text-accent-ink hover:opacity-90",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "rounded-[12px] px-3 py-1.5 text-xs",
  md: "rounded-[14px] px-4 py-2.5 text-sm",
};

const buttonClasses = computed(() => [
  "inline-flex items-center justify-center whitespace-nowrap font-semibold transition active:translate-y-px disabled:opacity-50",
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
