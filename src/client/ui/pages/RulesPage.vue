<script setup lang="ts">
import { ScrollText } from "@lucide/vue";
import AppCard from "../components/ui/AppCard.vue";
</script>

<template>
  <AppCard class="space-y-3">
    <div class="flex items-center gap-2">
      <ScrollText class="h-4 w-4 text-accent" />
      <h2 class="text-sm font-semibold text-ink">House Rules</h2>
    </div>
    <p class="py-5 text-center text-xs leading-relaxed text-ink-subtle">
      Shared household agreements and everyday expectations will live here.
    </p>
  </AppCard>
</template>
