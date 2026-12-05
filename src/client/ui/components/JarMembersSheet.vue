<script setup lang="ts">
import { Archive, ArchiveRestore, Trash2, UserMinus, UserPlus, Users } from "@lucide/vue";
import { computed, ref } from "vue";
import {
  parseMemberEmail,
  type InstanceMember,
  type JarMember,
} from "../../../shared/domain/jars/jar";
import type { DecryptedJarSummaryItem } from "../../application/ports";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  jarSummary: DecryptedJarSummaryItem;
  instanceMembers: readonly InstanceMember[];
  busy: boolean;
  offline: boolean;
  errorMessage: string | null;
  addCoOrganizer: (payload: {
    readonly memberId?: string;
    readonly email?: string;
  }) => Promise<boolean>;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  removeCoOrganizer: [memberId: string];
  toggleArchive: [archived: boolean];
  deleteJar: [];
}>();

const addMode = ref<"existing" | "email">("existing");
const selectedMemberId = ref("");
const inviteEmail = ref("");
const confirmingDelete = ref(false);

const isArchived = computed(() => props.jarSummary.jar.status === "archived");
const memberIdsInJar = computed(() => new Set(props.jarSummary.members.map((m) => m.memberId)));

const availableCandidates = computed(() =>
  props.instanceMembers.filter(
    (member) => member.revokedAt === null && !memberIdsInJar.value.has(member.id),
  ),
);

const effectiveAddMode = computed<"existing" | "email">(() =>
  availableCandidates.value.length > 0 ? addMode.value : "email",
);

const effectiveMemberId = computed<string>(() => {
  if (
    selectedMemberId.value.length > 0 &&
    availableCandidates.value.some((member) => member.id === selectedMemberId.value)
  ) {
    return selectedMemberId.value;
  }
  return availableCandidates.value[0]?.id ?? "";
});

const isInviteEmailValid = computed(() => parseMemberEmail(inviteEmail.value) !== null);

function memberLabel(member: JarMember): string {
  const match = props.instanceMembers.find((item) => item.id === member.memberId);
  return match?.email ?? member.memberId;
}

function roleLabel(role: JarMember["role"]): string {
  if (role === "owner") {
    return "Owner";
  }
  if (role === "organizer") {
    return "Co-Organizer";
  }
  return "Earner";
}

async function handleAddSubmit(): Promise<void> {
  if (effectiveAddMode.value === "existing") {
    const id = effectiveMemberId.value;
    if (id.length === 0) {
      return;
    }
    const ok = await props.addCoOrganizer({ memberId: id });
    if (ok) {
      selectedMemberId.value = "";
    }
    return;
  }
  const normalized = parseMemberEmail(inviteEmail.value);
  if (normalized === null) {
    return;
  }
  const ok = await props.addCoOrganizer({ email: normalized });
  if (ok) {
    inviteEmail.value = "";
  }
}

function handleSelectCandidate(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLSelectElement) {
    selectedMemberId.value = target.value;
  }
}
</script>

<template>
  <AppSheet
    :open="open"
    title="Jar members and status"
    description="Manage Co-Organizers, archive this Jar, or delete it permanently."
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-5">
      <section class="space-y-2.5">
        <div class="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <Users class="h-3.5 w-3.5 text-accent" />
          <span>People in this Jar</span>
        </div>

        <ul class="divide-y divide-border rounded-2xl border border-border bg-surface">
          <li
            v-for="member in jarSummary.members"
            :key="member.memberId"
            class="flex items-center justify-between gap-2 px-3.5 py-2.5"
          >
            <div class="min-w-0">
              <p class="truncate text-xs font-semibold text-ink">{{ memberLabel(member) }}</p>
              <p class="text-[11px] text-ink-subtle">{{ roleLabel(member.role) }}</p>
            </div>
            <AppButton
              v-if="member.role === 'organizer'"
              variant="ghost"
              size="sm"
              :data-testid="`remove-coorg-${member.memberId}`"
              :disabled="busy || offline || isArchived"
              @click="emit('removeCoOrganizer', member.memberId)"
            >
              <UserMinus class="mr-1 h-3.5 w-3.5 text-danger" />
              Remove
            </AppButton>
          </li>
        </ul>

        <p class="text-[11px] leading-relaxed text-ink-subtle">
          Removing a Co-Organizer blocks future changes but does not rotate past keys. Create a new
          Jar if you need a new key.
        </p>
      </section>

      <section v-if="!isArchived" class="space-y-2.5 border-t border-border pt-4">
        <div class="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <UserPlus class="h-3.5 w-3.5 text-accent" />
          <span>Add Co-Organizer</span>
        </div>

        <div v-if="availableCandidates.length > 0" class="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            :class="[
              'rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
              effectiveAddMode === 'existing'
                ? 'border-accent bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted',
            ]"
            @click="addMode = 'existing'"
          >
            Existing person
          </button>
          <button
            type="button"
            :class="[
              'rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
              effectiveAddMode === 'email'
                ? 'border-accent bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted',
            ]"
            @click="addMode = 'email'"
          >
            Invite by email
          </button>
        </div>

        <form class="space-y-2.5" @submit.prevent="handleAddSubmit">
          <select
            v-if="effectiveAddMode === 'existing'"
            aria-label="Select person to add as Co-Organizer"
            :value="effectiveMemberId"
            :disabled="busy || offline"
            class="w-full rounded-xl border border-border bg-surface px-3 py-2 text-base text-ink outline-none focus:border-accent sm:text-xs"
            @change="handleSelectCandidate"
          >
            <option
              v-for="candidate in availableCandidates"
              :key="candidate.id"
              :value="candidate.id"
            >
              {{ candidate.email }}
            </option>
          </select>

          <AppInput
            v-else
            id="add-coorg-email"
            v-model="inviteEmail"
            label="Co-Organizer email"
            type="email"
            placeholder="partner@example.com"
            :maxlength="254"
            :disabled="busy || offline"
          />

          <AppButton
            type="submit"
            variant="secondary"
            size="sm"
            block
            data-testid="add-coorg-submit"
            :disabled="busy || offline || (effectiveAddMode === 'email' && !isInviteEmailValid)"
          >
            <UserPlus class="mr-1.5 h-3.5 w-3.5" />
            Add Co-Organizer
          </AppButton>
        </form>
      </section>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <section class="space-y-3 border-t border-border pt-4">
        <div class="space-y-0.5">
          <p class="text-xs font-semibold text-danger">Danger zone</p>
          <p class="text-[11px] leading-relaxed text-ink-subtle">
            Archive makes this Jar read-only and keeps its history. Delete removes it permanently.
          </p>
        </div>

        <AppButton
          variant="secondary"
          block
          data-testid="archive-jar-button"
          :disabled="busy || offline"
          @click="emit('toggleArchive', !isArchived)"
        >
          <ArchiveRestore v-if="isArchived" class="mr-1.5 h-4 w-4" aria-hidden="true" />
          <Archive v-else class="mr-1.5 h-4 w-4" aria-hidden="true" />
          {{ isArchived ? "Restore Jar" : "Archive Jar" }}
        </AppButton>

        <div v-if="!confirmingDelete">
          <AppButton
            variant="danger"
            block
            data-testid="delete-jar-button"
            :disabled="busy || offline"
            @click="confirmingDelete = true"
          >
            <Trash2 class="mr-1.5 h-4 w-4" aria-hidden="true" />
            Delete Jar
          </AppButton>
        </div>
        <div
          v-else
          class="space-y-2.5 rounded-2xl border border-danger/40 bg-danger-soft p-3 text-xs"
        >
          <p class="font-semibold text-danger">
            Delete this Jar and all its tasks, rules, rewards, and history? This cannot be undone.
          </p>
          <div class="grid grid-cols-2 gap-2">
            <AppButton variant="secondary" size="sm" @click="confirmingDelete = false">
              Cancel
            </AppButton>
            <AppButton
              variant="danger"
              size="sm"
              data-testid="confirm-delete-jar-button"
              :disabled="busy || offline"
              @click="emit('deleteJar')"
            >
              Confirm delete
            </AppButton>
          </div>
        </div>
      </section>
    </div>
  </AppSheet>
</template>
