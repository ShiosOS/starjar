<script setup lang="ts">
withDefaults(
  defineProps<{
    id: string;
    label: string;
    modelValue: string;
    placeholder?: string;
    maxlength?: number;
    disabled?: boolean;
    monospace?: boolean;
  }>(),
  {
    placeholder: "",
    maxlength: 120,
    disabled: false,
    monospace: false,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: string];
}>();

function handleInput(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    emit("update:modelValue", target.value);
  }
}
</script>

<template>
  <label :for="id" class="block space-y-1.5">
    <span class="block text-xs font-medium text-ink-muted">{{ label }}</span>
    <input
      :id="id"
      type="text"
      :value="modelValue"
      :placeholder="placeholder"
      :maxlength="maxlength"
      :disabled="disabled"
      :class="[
        'w-full rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-ink outline-none placeholder:text-ink-subtle focus:border-accent disabled:opacity-60',
        monospace ? 'font-mono tracking-wide' : '',
      ]"
      @input="handleInput"
    />
  </label>
</template>
