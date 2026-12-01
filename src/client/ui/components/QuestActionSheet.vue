<script setup lang="ts">
import { Check, RotateCcw } from "@lucide/vue";
import { ref } from "vue";
import type { DecryptedQuestItem } from "../../application/ports";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

type QuestActionMode = "complete" | "approve" | "reject";

const props = defineProps<{
  open: boolean;
  mode: QuestActionMode;
  item: DecryptedQuestItem | null;
  profile: HouseholdProfile;
  busy: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  confirm: [payload: { mode: QuestActionMode; item: DecryptedQuestItem; note: string }];
}>();

const note = ref("");

function sheetTitle(): string {
  if (props.mode === "approve") {
    return "Approve with Note";
  }
  if (props.mode === "reject") {
    return "Send Task Back";
  }
  return props.item?.quest.requiresApproval ? "Submit Task" : "Complete Task";
}

function inputLabel(): string {
  if (props.mode === "approve") {
    return "Encouraging note";
  }
  return props.mode === "complete" ? "Note" : "Feedback";
}

function inputPlaceholder(): string {
  if (props.mode === "approve") {
    return "Great job cleaning up!";
  }
  return props.mode === "complete"
    ? "All done and tidied up!"
    : "Almost there — please wipe down the counter too";
}

function submitLabel(item: DecryptedQuestItem): string {
  if (props.busy) {
    return "Saving...";
  }
  if (props.mode === "approve") {
    return `Approve +${item.quest.points} ${props.profile.currencyName}`;
  }
  if (props.mode === "reject") {
    return "Send Back";
  }
  return item.quest.requiresApproval
    ? "Submit Task"
    : `Done · +${item.quest.points} ${props.profile.currencyName}`;
}

function submitForm(): void {
  if (props.item === null) {
    return;
  }
  emit("confirm", {
    mode: props.mode,
    item: props.item,
    note: note.value,
  });
}
</script>

<template>
  <AppSheet
    :open="open && item !== null"
    :title="sheetTitle()"
    @update:open="emit('update:open', $event)"
  >
    <form v-if="item !== null" class="space-y-4" @submit.prevent="submitForm">
      <div class="rounded-2xl border border-border bg-surface p-3.5">
        <div class="flex items-start justify-between gap-2">
          <p class="text-sm font-semibold text-ink">{{ item.payload.title }}</p>
          <span
            class="shrink-0 rounded-full bg-positive/15 px-2.5 py-0.5 text-xs font-bold text-positive tabular-nums"
          >
            +{{ item.quest.points }} {{ profile.currencyEmoji }}
          </span>
        </div>
        <p
          v-if="(mode === 'reject' || mode === 'approve') && item.pendingNote !== null"
          class="mt-2 rounded-xl bg-surface-card px-3 py-2 text-xs text-ink-muted"
        >
          Note: &ldquo;{{ item.pendingNote }}&rdquo;
        </p>
      </div>

      <AppInput
        id="quest-action-note"
        v-model="note"
        :label="inputLabel()"
        :placeholder="inputPlaceholder()"
        :maxlength="280"
        :disabled="busy"
      />

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton
        type="submit"
        :variant="mode === 'reject' ? 'danger' : 'primary'"
        block
        :disabled="busy"
      >
        <RotateCcw v-if="mode === 'reject'" class="mr-1.5 h-4 w-4" />
        <Check v-else class="mr-1.5 h-4 w-4" />
        {{ submitLabel(item) }}
      </AppButton>
    </form>
  </AppSheet>
</template>
