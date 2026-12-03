<script setup lang="ts">
import { Shield, UserMinus, UserPlus } from "@lucide/vue";
import { computed, ref } from "vue";
import { parseMemberEmail, type InstanceMember } from "../../../shared/domain/jars/jar";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  currentMemberId: string;
  members: readonly InstanceMember[];
  loading: boolean;
  busy: boolean;
  offline: boolean;
  errorMessage: string | null;
  savedNotice: string | null;
  inviteMember: (payload: {
    readonly email: string;
    readonly canCreateJars: boolean;
  }) => Promise<boolean>;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  toggleCanCreateJars: [payload: { memberId: string; canCreateJars: boolean }];
  revoke: [memberId: string];
}>();

const emailInput = ref("");
const inviteCanCreateJars = ref(false);
const pendingRevokeId = ref<string | null>(null);

const activeMembers = computed(() => props.members.filter((item) => item.revokedAt === null));
const revokedMembers = computed(() => props.members.filter((item) => item.revokedAt !== null));
const activeAdminCount = computed(() => activeMembers.value.filter((item) => item.isAdmin).length);
const isInviteEmailValid = computed(() => parseMemberEmail(emailInput.value) !== null);

function canRevokeMember(member: InstanceMember): boolean {
  if (member.id === props.currentMemberId) {
    return false;
  }
  if (member.isAdmin && activeAdminCount.value <= 1) {
    return false;
  }
  return true;
}

async function handleInvite(): Promise<void> {
  const normalized = parseMemberEmail(emailInput.value);
  if (normalized === null) {
    return;
  }
  const ok = await props.inviteMember({
    email: normalized,
    canCreateJars: inviteCanCreateJars.value,
  });
  if (ok) {
    emailInput.value = "";
    inviteCanCreateJars.value = false;
  }
}

function confirmRevoke(memberId: string): void {
  pendingRevokeId.value = null;
  emit("revoke", memberId);
}

async function handleRestore(email: string): Promise<void> {
  await props.inviteMember({
    email,
    canCreateJars: false,
  });
}
</script>

<template>
  <AppSheet
    :open="open"
    title="Household people"
    description="Invite people by email, manage who can create Jars, or revoke access."
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-5">
      <form class="space-y-3" @submit.prevent="handleInvite">
        <AppInput
          id="admin-invite-email"
          v-model="emailInput"
          data-testid="invite-member-email"
          label="Email"
          type="email"
          placeholder="family@example.com"
          :maxlength="254"
          :disabled="busy || offline"
        />

        <div
          class="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-3.5 py-2.5"
        >
          <span class="text-xs font-medium text-ink">Can create Jars and invite people</span>
          <button
            type="button"
            role="switch"
            aria-label="Allow invited member to create Jars"
            :aria-checked="inviteCanCreateJars"
            :disabled="busy || offline"
            :class="[
              'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
              inviteCanCreateJars ? 'bg-accent' : 'bg-border',
            ]"
            @click="inviteCanCreateJars = !inviteCanCreateJars"
          >
            <span
              :class="[
                'inline-block h-4 w-4 rounded-full bg-white transition-transform',
                inviteCanCreateJars ? 'translate-x-6' : 'translate-x-1',
              ]"
            />
          </button>
        </div>

        <AppButton
          type="submit"
          block
          data-testid="invite-member-submit"
          :disabled="busy || offline || !isInviteEmailValid"
        >
          <UserPlus class="mr-1.5 h-4 w-4" />
          {{ busy ? "Inviting..." : "Invite member" }}
        </AppButton>
      </form>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <p v-if="savedNotice !== null" class="text-xs text-positive">
        {{ savedNotice }}
      </p>

      <section class="space-y-2 border-t border-border pt-4">
        <div class="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <Shield class="h-3.5 w-3.5 text-accent" />
          <span>Active members</span>
          <span
            class="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-subtle tabular-nums"
          >
            {{ activeMembers.length }}
          </span>
        </div>

        <p v-if="loading && activeMembers.length === 0" class="text-xs text-ink-subtle">
          Loading members...
        </p>

        <ul class="space-y-2">
          <li
            v-for="member in activeMembers"
            :key="member.id"
            :data-testid="`admin-member-${member.id}`"
            class="space-y-2.5 rounded-2xl border border-border bg-surface p-3"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="truncate text-xs font-semibold text-ink">{{ member.email }}</p>
                <div class="mt-0.5 flex flex-wrap gap-1.5">
                  <span
                    v-if="member.isAdmin"
                    class="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-accent"
                  >
                    Admin
                  </span>
                  <span
                    v-if="member.id === currentMemberId"
                    class="rounded-full bg-surface-card px-2 py-0.5 text-[10px] font-medium text-ink-subtle"
                  >
                    You
                  </span>
                </div>
              </div>

              <AppButton
                v-if="canRevokeMember(member) && pendingRevokeId !== member.id"
                variant="ghost"
                size="sm"
                :data-testid="`revoke-member-${member.id}`"
                :disabled="busy || offline"
                @click="pendingRevokeId = member.id"
              >
                <UserMinus class="mr-1 h-3.5 w-3.5 text-danger" />
                Revoke
              </AppButton>
            </div>

            <div class="flex items-center justify-between gap-3">
              <span class="text-xs text-ink-subtle">Can create Jars and invite people</span>
              <button
                type="button"
                role="switch"
                :aria-label="`Can create Jars for ${member.email}`"
                :aria-checked="member.canCreateJars"
                :disabled="busy || offline || member.isAdmin"
                :class="[
                  'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
                  member.canCreateJars ? 'bg-accent' : 'bg-border',
                ]"
                @click="
                  emit('toggleCanCreateJars', {
                    memberId: member.id,
                    canCreateJars: !member.canCreateJars,
                  })
                "
              >
                <span
                  :class="[
                    'inline-block h-4 w-4 rounded-full bg-white transition-transform',
                    member.canCreateJars ? 'translate-x-6' : 'translate-x-1',
                  ]"
                />
              </button>
            </div>

            <div
              v-if="pendingRevokeId === member.id"
              class="flex items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs"
            >
              <span class="font-medium text-danger">Revoke access?</span>
              <div class="flex items-center gap-1.5">
                <AppButton variant="secondary" size="sm" @click="pendingRevokeId = null">
                  Cancel
                </AppButton>
                <AppButton
                  variant="danger"
                  size="sm"
                  :disabled="busy || offline"
                  @click="confirmRevoke(member.id)"
                >
                  Confirm
                </AppButton>
              </div>
            </div>
          </li>
        </ul>
      </section>

      <section v-if="revokedMembers.length > 0" class="space-y-2 border-t border-border pt-4">
        <div class="flex items-center gap-1.5 text-xs font-semibold text-ink-subtle">
          <span>Revoked</span>
          <span class="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold tabular-nums">
            {{ revokedMembers.length }}
          </span>
        </div>
        <ul class="space-y-1.5">
          <li
            v-for="member in revokedMembers"
            :key="member.id"
            class="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs"
          >
            <span class="truncate text-ink-muted">{{ member.email }}</span>
            <AppButton
              variant="secondary"
              size="sm"
              :data-testid="`restore-member-${member.id}`"
              :disabled="busy || offline"
              @click="handleRestore(member.email)"
            >
              Restore
            </AppButton>
          </li>
        </ul>
      </section>
    </div>
  </AppSheet>
</template>
