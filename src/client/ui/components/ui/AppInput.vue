<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    id: string;
    label: string;
    modelValue: string;
    type?: "text" | "password" | "email";
    inputmode?: "text" | "numeric" | "email";
    autocomplete?: string;
    placeholder?: string;
    maxlength?: number;
    disabled?: boolean;
    monospace?: boolean;
    digitsOnly?: boolean;
  }>(),
  {
    type: "text",
    inputmode: "text",
    autocomplete: "off",
    placeholder: "",
    maxlength: 120,
    disabled: false,
    monospace: false,
    digitsOnly: false,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: string];
}>();

function handleInput(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    if (props.digitsOnly) {
      const cleaned = target.value.replace(/\D/g, "").slice(0, props.maxlength);
      target.value = cleaned;
      emit("update:modelValue", cleaned);
      return;
    }
    emit("update:modelValue", target.value);
  }
}
</script>

<template>
  <label :for="id" class="block space-y-1.5">
    <span class="block text-xs font-semibold text-ink-muted">{{ label }}</span>
    <input
      :id="id"
      :type="type"
      :inputmode="inputmode"
      :autocomplete="autocomplete"
      :value="modelValue"
      :placeholder="placeholder"
      :maxlength="maxlength"
      :disabled="disabled"
      :class="[
        'w-full rounded-[14px] border border-border bg-surface-card px-3.5 py-2.5 text-base text-ink outline-none placeholder:text-ink-subtle focus:border-accent disabled:opacity-50 sm:text-sm',
        monospace ? 'font-mono tracking-wide' : '',
      ]"
      @input="handleInput"
    />
  </label>
</template>
