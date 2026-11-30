<script setup lang="ts">
import {
  HOUSEHOLD_PROFILE_LIMITS,
  type HouseholdProfile,
} from "../../../shared/domain/household/household";
import AppInput from "./ui/AppInput.vue";

const props = defineProps<{
  idPrefix: string;
  modelValue: HouseholdProfile;
  disabled: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [profile: HouseholdProfile];
}>();

function updateField<K extends keyof HouseholdProfile>(key: K, value: HouseholdProfile[K]): void {
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}
</script>

<template>
  <div class="space-y-3">
    <div class="grid grid-cols-2 gap-3">
      <AppInput
        :id="`${idPrefix}-member-a`"
        :model-value="modelValue.memberAName"
        label="Member A Name"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.memberAName"
        :disabled="disabled"
        @update:model-value="updateField('memberAName', $event)"
      />
      <AppInput
        :id="`${idPrefix}-member-b`"
        :model-value="modelValue.memberBName"
        label="Member B Name"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.memberBName"
        :disabled="disabled"
        @update:model-value="updateField('memberBName', $event)"
      />
    </div>

    <div class="grid grid-cols-2 gap-3">
      <AppInput
        :id="`${idPrefix}-assigner-label`"
        :model-value="modelValue.assignerRoleLabel"
        label="Assigner Title"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.assignerRoleLabel"
        :disabled="disabled"
        @update:model-value="updateField('assignerRoleLabel', $event)"
      />
      <AppInput
        :id="`${idPrefix}-earner-label`"
        :model-value="modelValue.earnerRoleLabel"
        label="Earner Title"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.earnerRoleLabel"
        :disabled="disabled"
        @update:model-value="updateField('earnerRoleLabel', $event)"
      />
    </div>

    <div class="grid grid-cols-3 gap-3">
      <div class="col-span-2">
        <AppInput
          :id="`${idPrefix}-currency-name`"
          :model-value="modelValue.currencyName"
          label="Currency Name"
          :maxlength="HOUSEHOLD_PROFILE_LIMITS.currencyName"
          :disabled="disabled"
          @update:model-value="updateField('currencyName', $event)"
        />
      </div>
      <AppInput
        :id="`${idPrefix}-currency-emoji`"
        :model-value="modelValue.currencyEmoji"
        label="Emoji"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.currencyEmoji"
        :disabled="disabled"
        @update:model-value="updateField('currencyEmoji', $event)"
      />
    </div>
  </div>
</template>
