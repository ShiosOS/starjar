<script setup lang="ts">
import { defineAsyncComponent } from "vue";
import type { PointAdjustmentKind } from "../../../shared/domain/activity/activity-entry";
import type { CustomThemeScope } from "../../../shared/domain/device/device-preferences";
import type { RoleSwapBalanceMode } from "../../../shared/domain/household/household";
import type { AppController, AppStateSnapshot } from "../../application/controller-types";
import type {
  CreateNewJarInput,
  DecryptedHouseRuleItem,
  DecryptedJarSummaryItem,
  DecryptedQuestItem,
  DecryptedRedemptionItem,
  HouseRuleDraftInput,
  QuestDraftInput,
  RewardDraftInput,
  RuleSlipInput,
  SaveCustomThemeInput,
} from "../../application/ports";
import type { AppTab } from "../components/navigation";
import type { ActiveSheet } from "./active-sheet";

const AdminMembersSheet = defineAsyncComponent(() => import("../components/AdminMembersSheet.vue"));
const CreateJarSheet = defineAsyncComponent(() => import("../components/CreateJarSheet.vue"));
const DiagnosticsSheet = defineAsyncComponent(() => import("../components/DiagnosticsSheet.vue"));
const JarMembersSheet = defineAsyncComponent(() => import("../components/JarMembersSheet.vue"));
const JarSwitcherSheet = defineAsyncComponent(() => import("../components/JarSwitcherSheet.vue"));
const QuestActionSheet = defineAsyncComponent(() => import("../components/QuestActionSheet.vue"));
const QuestFormSheet = defineAsyncComponent(() => import("../components/QuestFormSheet.vue"));
const QuickAdjustSheet = defineAsyncComponent(() => import("../components/QuickAdjustSheet.vue"));
const RedemptionResolveSheet = defineAsyncComponent(
  () => import("../components/RedemptionResolveSheet.vue"),
);
const RewardFormSheet = defineAsyncComponent(() => import("../components/RewardFormSheet.vue"));
const RoleSwapSheet = defineAsyncComponent(() => import("../components/RoleSwapSheet.vue"));
const RuleFormSheet = defineAsyncComponent(() => import("../components/RuleFormSheet.vue"));
const RuleSlipSheet = defineAsyncComponent(() => import("../components/RuleSlipSheet.vue"));
const ThemeEditorSheet = defineAsyncComponent(() => import("../components/ThemeEditorSheet.vue"));

const props = defineProps<{
  controller: AppController;
  state: AppStateSnapshot;
  activeSheet: ActiveSheet | null;
  canCreateJars: boolean;
  copyableJars: readonly DecryptedJarSummaryItem[];
  isArchivedJar: boolean;
}>();

const emit = defineEmits<{
  close: [];
  openCreateJar: [];
  createdJar: [];
  navigateTab: [tab: AppTab];
}>();

function handleSheetOpenChange(kind: ActiveSheet["kind"], open: boolean): void {
  if (!open && props.activeSheet?.kind === kind) {
    emit("close");
  }
}

async function handleSelectJar(jarId: string): Promise<void> {
  emit("close");
  await props.controller.selectJar(jarId);
  if (props.state.session?.kind === "ready") {
    emit("navigateTab", "tasks");
  }
}

async function handleCreateJar(input: CreateNewJarInput): Promise<void> {
  const result = await props.controller.createNewJar(input);
  if (result !== null) {
    emit("createdJar");
  }
}

async function handleDeleteActiveJar(): Promise<void> {
  const ok = await props.controller.deleteJar(props.state.activeJarId);
  if (ok) {
    emit("close");
    emit("navigateTab", "tasks");
  }
}

async function handleAdjustPoints(payload: {
  kind: PointAdjustmentKind;
  amount: number;
  note: string;
}): Promise<void> {
  const ok = await props.controller.adjustPoints(payload);
  if (ok) {
    emit("close");
    emit("navigateTab", "history");
  }
}

async function handleSwapRoles(balanceMode: RoleSwapBalanceMode): Promise<void> {
  const ok = await props.controller.swapRoles(balanceMode);
  if (ok) {
    emit("close");
    emit("navigateTab", "history");
  }
}

async function handleSaveQuest(payload: {
  questId: string | null;
  draft: QuestDraftInput;
}): Promise<void> {
  const ok = await props.controller.saveQuest(payload.questId, payload.draft);
  if (ok) {
    emit("close");
  }
}

async function handleArchiveQuest(questId: string): Promise<void> {
  const ok = await props.controller.archiveQuest(questId);
  if (ok) {
    emit("close");
  }
}

async function handleQuestActionConfirm(payload: {
  mode: "complete" | "approve" | "reject";
  item: DecryptedQuestItem;
  note: string;
}): Promise<void> {
  const ok =
    payload.mode === "complete"
      ? await props.controller.completeQuest(payload.item, payload.note)
      : payload.mode === "approve"
        ? await props.controller.approveQuest(payload.item, payload.note)
        : await props.controller.rejectQuest(payload.item, payload.note);
  if (ok || props.state.previewAsEarner) {
    emit("close");
  }
}

async function handleSaveRule(payload: {
  ruleId: string | null;
  draft: HouseRuleDraftInput;
}): Promise<void> {
  const ok = await props.controller.saveHouseRule(payload.ruleId, payload.draft);
  if (ok) {
    emit("close");
  }
}

async function handleDeleteRule(ruleId: string): Promise<void> {
  const ok = await props.controller.deleteHouseRule(ruleId);
  if (ok) {
    emit("close");
  }
}

async function handleRecordRuleSlip(payload: {
  item: DecryptedHouseRuleItem;
  input: RuleSlipInput;
}): Promise<void> {
  const ok = await props.controller.recordRuleSlip(payload.item, payload.input);
  if (ok) {
    emit("close");
  }
}

async function handleSaveReward(payload: {
  rewardId: string | null;
  draft: RewardDraftInput;
}): Promise<void> {
  const ok = await props.controller.saveReward(payload.rewardId, payload.draft);
  if (ok) {
    emit("close");
  }
}

async function handleResolveRedemption(payload: {
  mode: "fulfill" | "refund";
  item: DecryptedRedemptionItem;
  note: string;
}): Promise<void> {
  const ok =
    payload.mode === "fulfill"
      ? await props.controller.fulfillRedemption(payload.item, payload.note)
      : await props.controller.refundRedemption(payload.item, payload.note);
  if (ok) {
    emit("close");
  }
}

async function handleSaveCustomTheme(input: SaveCustomThemeInput): Promise<void> {
  const ok = await props.controller.saveCustomTheme(input);
  if (ok || props.state.previewAsEarner) {
    emit("close");
  }
}

async function handleDeleteCustomTheme(payload: {
  scope: CustomThemeScope;
  themeId: string;
}): Promise<void> {
  const ok = await props.controller.deleteCustomTheme(payload.scope, payload.themeId);
  if ((ok || props.state.previewAsEarner) && props.activeSheet?.kind === "theme_editor") {
    emit("close");
  }
}
</script>

<template>
  <template v-if="state.session?.kind === 'ready'">
    <QuickAdjustSheet
      v-if="activeSheet?.kind === 'adjust'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :initial-kind="activeSheet.initialKind"
      :current-balance="state.session.household.balance"
      :profile="state.session.profile"
      :busy="state.busy"
      :offline="state.isOffline"
      :error-message="state.errorMessage"
      @update:open="handleSheetOpenChange('adjust', $event)"
      @submit="handleAdjustPoints"
      @save-presets="controller.saveQuickNotes($event)"
    />

    <RoleSwapSheet
      v-else-if="activeSheet?.kind === 'role_swap'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :household="state.session.household"
      :profile="state.session.profile"
      :busy="state.busy"
      :error-message="state.errorMessage"
      @update:open="handleSheetOpenChange('role_swap', $event)"
      @confirm="handleSwapRoles"
    />

    <DiagnosticsSheet
      v-else-if="activeSheet?.kind === 'diagnostics'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :app-version="state.appVersion"
      :live-connected="state.liveConnected"
      :is-offline="state.isOffline"
      :pending-queue-count="state.pendingQueueCount"
      :conflict-count="state.syncConflicts.length"
      :cached-at="state.cachedAt"
      :busy="state.busy || state.replayingQueue"
      @update:open="handleSheetOpenChange('diagnostics', $event)"
      @clear-cache-and-reload="controller.clearCacheAndReload()"
    />

    <QuestFormSheet
      v-else-if="activeSheet?.kind === 'quest_form'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :editing-item="activeSheet.editing"
      :profile="state.session.profile"
      :timezone="state.session.household.timezone"
      :busy="state.busy"
      :error-message="state.errorMessage"
      @update:open="handleSheetOpenChange('quest_form', $event)"
      @submit="handleSaveQuest"
      @archive="handleArchiveQuest"
    />

    <QuestActionSheet
      v-else-if="activeSheet?.kind === 'quest_action'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :mode="activeSheet.mode"
      :item="activeSheet.item"
      :profile="state.session.profile"
      :busy="state.busy"
      :error-message="state.errorMessage"
      @update:open="handleSheetOpenChange('quest_action', $event)"
      @confirm="handleQuestActionConfirm"
    />

    <RuleFormSheet
      v-else-if="activeSheet?.kind === 'rule_form'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :editing-item="activeSheet.editing"
      :profile="state.session.profile"
      :busy="state.busy"
      :error-message="state.errorMessage"
      @update:open="handleSheetOpenChange('rule_form', $event)"
      @submit="handleSaveRule"
      @delete="handleDeleteRule"
    />

    <RuleSlipSheet
      v-else-if="activeSheet?.kind === 'rule_slip'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :item="activeSheet.item"
      :profile="state.session.profile"
      :busy="state.busy"
      :offline="state.isOffline"
      :error-message="state.errorMessage"
      @update:open="handleSheetOpenChange('rule_slip', $event)"
      @submit="handleRecordRuleSlip"
    />

    <RewardFormSheet
      v-else-if="activeSheet?.kind === 'reward_form'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :editing-item="activeSheet.editing"
      :profile="state.session.profile"
      :busy="state.busy"
      :error-message="state.errorMessage"
      @update:open="handleSheetOpenChange('reward_form', $event)"
      @submit="handleSaveReward"
    />

    <RedemptionResolveSheet
      v-else-if="activeSheet?.kind === 'redemption_resolve'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :mode="activeSheet.mode"
      :item="activeSheet.item"
      :profile="state.session.profile"
      :busy="state.busy"
      :error-message="state.errorMessage"
      @update:open="handleSheetOpenChange('redemption_resolve', $event)"
      @confirm="handleResolveRedemption"
    />

    <ThemeEditorSheet
      v-else-if="activeSheet?.kind === 'theme_editor'"
      :key="activeSheet.key"
      :open="!state.isLocked"
      :editing-theme="activeSheet.editing"
      :remixing-theme="activeSheet.remixing"
      :initial-mode="state.resolvedTheme.mode"
      :profile="state.session.profile"
      :busy="state.busy"
      :offline="state.isOffline"
      :read-only="isArchivedJar"
      :error-message="state.errorMessage"
      @update:open="handleSheetOpenChange('theme_editor', $event)"
      @save="handleSaveCustomTheme"
      @delete="handleDeleteCustomTheme"
    />
  </template>

  <JarSwitcherSheet
    v-if="activeSheet?.kind === 'jar_switcher' && state.member !== null"
    :key="activeSheet.key"
    :open="!state.isLocked"
    :jars="state.jars"
    :active-jar-id="state.activeJarId"
    :can-create-jars="canCreateJars && !state.previewAsEarner"
    :busy="state.busy"
    :offline="state.isOffline"
    @update:open="handleSheetOpenChange('jar_switcher', $event)"
    @select="handleSelectJar"
    @open-create="emit('openCreateJar')"
  />

  <CreateJarSheet
    v-else-if="activeSheet?.kind === 'create_jar' && state.member !== null"
    :key="activeSheet.key"
    :open="!state.isLocked"
    :current-member-id="state.member.memberId ?? state.member.slot"
    :instance-members="state.instanceMembers"
    :copyable-jars="copyableJars"
    :busy="state.busy"
    :error-message="state.errorMessage"
    :created="activeSheet.created"
    @update:open="handleSheetOpenChange('create_jar', $event)"
    @submit="handleCreateJar"
    @done="emit('close')"
  />

  <JarMembersSheet
    v-else-if="activeSheet?.kind === 'jar_members' && state.activeJarSummary !== null"
    :key="activeSheet.key"
    :open="!state.isLocked"
    :jar-summary="state.activeJarSummary"
    :instance-members="state.instanceMembers"
    :busy="state.busy"
    :offline="state.isOffline"
    :error-message="state.errorMessage"
    :add-co-organizer="(payload) => controller.addCoOrganizer(state.activeJarId, payload)"
    @update:open="handleSheetOpenChange('jar_members', $event)"
    @remove-co-organizer="controller.removeCoOrganizer(state.activeJarId, $event)"
    @toggle-archive="controller.setJarArchived(state.activeJarId, $event)"
    @delete-jar="handleDeleteActiveJar"
  />

  <AdminMembersSheet
    v-else-if="activeSheet?.kind === 'admin_members' && state.member !== null"
    :key="activeSheet.key"
    :open="!state.isLocked"
    :current-member-id="state.member.memberId ?? state.member.slot"
    :members="state.instanceMembers"
    :loading="state.loadingMembers"
    :busy="state.busy"
    :offline="state.isOffline"
    :error-message="state.errorMessage"
    :saved-notice="state.savedNotice"
    :invite-member="(payload) => controller.inviteInstanceMember(payload)"
    @update:open="handleSheetOpenChange('admin_members', $event)"
    @toggle-can-create-jars="
      controller.setMemberCanCreateJars($event.memberId, $event.canCreateJars)
    "
    @revoke="controller.revokeInstanceMember($event)"
  />
</template>
