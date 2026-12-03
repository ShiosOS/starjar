<script setup lang="ts">
import { Share, Smartphone } from "@lucide/vue";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";

const emit = defineEmits<{
  dismiss: [];
}>();
</script>

<template>
  <AppCard tone="warning">
    <div class="flex items-start gap-3">
      <div class="rounded-2xl bg-surface p-2.5 text-warning">
        <Smartphone class="h-5 w-5" />
      </div>
      <div class="space-y-2">
        <h2 class="text-sm font-semibold text-warning">Add Starjar to your Home Screen on iOS</h2>
        <p class="text-xs leading-relaxed text-ink-muted">
          Safari keeps browser storage separate from Home Screen apps and enables push notifications
          only after installation.
        </p>
        <ol class="list-inside list-decimal space-y-1 text-xs text-ink-muted">
          <li>
            Tap <Share class="mx-0.5 inline h-3.5 w-3.5 text-ink" /> <strong>Share</strong> in
            Safari
          </li>
          <li>Tap <strong>Add to Home Screen</strong></li>
          <li>Open <strong>Starjar</strong> from your Home Screen before linking this device</li>
        </ol>
        <div class="pt-1">
          <AppButton variant="ghost" size="sm" @click="emit('dismiss')">
            Continue in browser
          </AppButton>
        </div>
      </div>
    </div>
  </AppCard>
</template>
