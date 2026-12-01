<script setup lang="ts">
import { Archive, Check, ChevronDown, ChevronRight, KeyRound, Plus } from "@lucide/vue";
import { computed, ref } from "vue";
import { earnerDisplayName } from "../../../shared/domain/household/household";
import { assignerSlotForJar } from "../../../shared/domain/jars/jar";
import type { DecryptedJarSummaryItem } from "../../application/ports";
import AppButton from "./ui/AppButton.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  jars: readonly DecryptedJarSummaryItem[];
  activeJarId: string;
  canCreateJars: boolean;
  busy: boolean;
  offline: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  select: [jarId: string];
  openCreate: [];
}>();

const showArchived = ref(false);

const earnerJars = computed(() =>
  props.jars.filter((item) => item.jar.status === "active" && item.role === "earner"),
);

const organizingJars = computed(() =>
  props.jars.filter((item) => item.jar.status === "active" && item.role !== "earner"),
);

const archivedJars = computed(() => props.jars.filter((item) => item.jar.status === "archived"));

function jarDisplayTitle(item: DecryptedJarSummaryItem): string {
  if (item.profile === null) {
    return item.fallbackTitle;
  }
  return earnerDisplayName(item.profile, assignerSlotForJar(item.jar));
}

function handleSelect(jarId: string): void {
  emit("select", jarId);
  emit("update:open", false);
}
</script>

<template>
  <AppSheet
    :open="open"
    title="Your Jars"
    description="Switch between Jars or start a new one."
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-4">
      <section v-if="earnerJars.length > 0" class="space-y-2">
        <h3 class="text-xs font-semibold tracking-wide text-ink-subtle uppercase">My Jars</h3>
        <ul class="space-y-2">
          <li v-for="item in earnerJars" :key="item.jar.id">
            <button
              type="button"
              :data-testid="`jar-option-${item.jar.id}`"
              :class="[
                'flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition',
                item.jar.id === activeJarId
                  ? 'border-accent bg-accent-soft'
                  : 'border-border bg-surface hover:border-accent/50',
              ]"
              @click="handleSelect(item.jar.id)"
            >
              <div class="flex min-w-0 items-center gap-3">
                <div
                  class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-card text-base"
                >
                  <KeyRound v-if="item.needsPairing" class="h-4 w-4 text-warning" />
                  <span v-else>{{ item.profile?.currencyEmoji ?? "⭐" }}</span>
                </div>
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <p class="truncate text-sm font-semibold text-ink">
                      {{ jarDisplayTitle(item) }}
                    </p>
                    <span
                      v-if="item.needsPairing"
                      class="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning"
                    >
                      Link Jar
                    </span>
                  </div>
                  <p v-if="item.profile !== null" class="text-xs text-ink-subtle tabular-nums">
                    {{ item.jar.balance }} {{ item.profile.currencyName }}
                  </p>
                </div>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span
                  v-if="item.pendingApprovalsCount > 0"
                  class="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-ink tabular-nums"
                >
                  {{ item.pendingApprovalsCount }}
                </span>
                <Check v-if="item.jar.id === activeJarId" class="h-4 w-4 text-accent" />
              </div>
            </button>
          </li>
        </ul>
      </section>

      <section v-if="organizingJars.length > 0" class="space-y-2">
        <h3 class="text-xs font-semibold tracking-wide text-ink-subtle uppercase">Organizing</h3>
        <ul class="space-y-2">
          <li v-for="item in organizingJars" :key="item.jar.id">
            <button
              type="button"
              :data-testid="`jar-option-${item.jar.id}`"
              :class="[
                'flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition',
                item.jar.id === activeJarId
                  ? 'border-accent bg-accent-soft'
                  : 'border-border bg-surface hover:border-accent/50',
              ]"
              @click="handleSelect(item.jar.id)"
            >
              <div class="flex min-w-0 items-center gap-3">
                <div
                  class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-card text-base"
                >
                  <KeyRound v-if="item.needsPairing" class="h-4 w-4 text-warning" />
                  <span v-else>{{ item.profile?.currencyEmoji ?? "⭐" }}</span>
                </div>
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <p class="truncate text-sm font-semibold text-ink">
                      {{ jarDisplayTitle(item) }}
                    </p>
                    <span
                      v-if="item.needsPairing"
                      class="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning"
                    >
                      Link Jar
                    </span>
                  </div>
                  <p v-if="item.profile !== null" class="text-xs text-ink-subtle tabular-nums">
                    {{ item.jar.balance }} {{ item.profile.currencyName }}
                    <span v-if="item.role === 'organizer'"> &middot; Co-Organizer</span>
                  </p>
                </div>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span
                  v-if="item.pendingApprovalsCount > 0"
                  class="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-ink tabular-nums"
                >
                  {{ item.pendingApprovalsCount }}
                </span>
                <Check v-if="item.jar.id === activeJarId" class="h-4 w-4 text-accent" />
              </div>
            </button>
          </li>
        </ul>
      </section>

      <section v-if="archivedJars.length > 0" class="space-y-2">
        <button
          type="button"
          data-testid="archived-jars-toggle"
          class="flex w-full items-center justify-between text-xs font-semibold tracking-wide text-ink-subtle uppercase transition hover:text-ink"
          @click="showArchived = !showArchived"
        >
          <span class="flex items-center gap-1.5">
            <Archive class="h-3.5 w-3.5" />
            Archived ({{ archivedJars.length }})
          </span>
          <ChevronDown v-if="showArchived" class="h-4 w-4" />
          <ChevronRight v-else class="h-4 w-4" />
        </button>

        <ul v-if="showArchived" class="space-y-2">
          <li v-for="item in archivedJars" :key="item.jar.id">
            <button
              type="button"
              :data-testid="`jar-option-${item.jar.id}`"
              :class="[
                'flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left opacity-80 transition',
                item.jar.id === activeJarId
                  ? 'border-accent bg-accent-soft'
                  : 'border-border bg-surface hover:border-accent/50',
              ]"
              @click="handleSelect(item.jar.id)"
            >
              <div class="flex min-w-0 items-center gap-3">
                <div
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-card text-sm"
                >
                  <Archive class="h-4 w-4 text-ink-subtle" />
                </div>
                <div class="min-w-0">
                  <p class="truncate text-sm font-semibold text-ink">{{ jarDisplayTitle(item) }}</p>
                  <p class="text-xs text-ink-subtle">Archived &middot; Read-only</p>
                </div>
              </div>
              <Check v-if="item.jar.id === activeJarId" class="h-4 w-4 text-accent" />
            </button>
          </li>
        </ul>
      </section>

      <div v-if="canCreateJars" class="pt-1">
        <AppButton
          block
          data-testid="new-jar-button"
          :disabled="busy || offline"
          @click="emit('openCreate')"
        >
          <Plus class="mr-1.5 h-4 w-4" />
          New Jar
        </AppButton>
      </div>
    </div>
  </AppSheet>
</template>
