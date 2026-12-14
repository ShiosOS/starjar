import { validateHouseholdProfile } from "../../shared/domain/household/household";
import { PRIMARY_JAR_ID } from "../../shared/domain/jars/jar";
import { encodeRecoveryKey } from "../../shared/domain/privacy/recovery-key";
import {
  errorText,
  jarDataScopeFor,
  jarKeyScopeFor,
  type AppController,
  type ControllerRuntime,
} from "./controller-types";
import type { CreateNewJarInput } from "./ports";
import { profileAad, questPayloadAad, rewardPayloadAad, rulePayloadAad } from "./workspace-codec";

type JarAdminMethods = Pick<
  AppController,
  | "createNewJar"
  | "setJarArchived"
  | "deleteJar"
  | "addCoOrganizer"
  | "removeCoOrganizer"
  | "loadInstanceMembers"
  | "inviteInstanceMember"
  | "setMemberCanCreateJars"
  | "revokeInstanceMember"
>;

export function createJarAdminActions(rt: ControllerRuntime): JarAdminMethods {
  return {
    async createNewJar(
      input: CreateNewJarInput,
    ): Promise<{ readonly jarId: string; readonly backupCode: string } | null> {
      const snapshot = rt.getState();
      if (snapshot.member === null) {
        return null;
      }
      if (!rt.guardNotPreviewing()) {
        return null;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Creating a Jar requires an internet connection." });
        return null;
      }
      const member = snapshot.member;
      const epoch = rt.nextEpoch();
      rt.beginBusy({ errorMessage: null, savedNotice: null, justInitialized: false });
      try {
        const validated = validateHouseholdProfile(input.profile);
        const newJarId = rt.deps.createId();
        const rawKey = rt.deps.cipher.generateRawKey();
        const keyFingerprint = await rt.deps.cipher.computeFingerprint(rawKey);
        const encryptedProfile = await rt.deps.cipher.encryptJson(
          rawKey,
          profileAad(newJarId),
          validated,
        );

        const created = await rt.deps.api.createJar({
          id: newJarId,
          ...(input.earnerMemberId !== undefined ? { earnerMemberId: input.earnerMemberId } : {}),
          ...(input.earnerEmail !== undefined ? { earnerEmail: input.earnerEmail } : {}),
          ...(input.coOrganizerIds !== undefined && input.coOrganizerIds.length > 0
            ? { coOrganizerIds: input.coOrganizerIds }
            : {}),
          keyFingerprint,
          encryptedProfile,
          timezone: rt.deps.platform.detectTimezone(),
        });

        await rt.deps.keyStore.saveKey(jarKeyScopeFor(member, created.jar.id), rawKey);
        const backupCode = encodeRecoveryKey(rawKey);

        let copyWarning: string | null = null;
        if (input.copyFrom !== undefined && input.copyFrom !== null) {
          const { sourceJarId, copyTasks, copyRules, copyRewards } = input.copyFrom;
          if (copyTasks || copyRules || copyRewards) {
            try {
              const sourceKey = await rt.loadJarKey(member, sourceJarId);
              if (sourceKey === null) {
                copyWarning =
                  "Jar created, but items could not be copied because the source Jar is not linked on this device.";
              } else {
                const sourceSync = await rt.deps.api.syncJarWorkspace(sourceJarId, {
                  includeArchivedQuests: false,
                  includeInactiveRewards: false,
                  activityLimit: 1,
                });
                const sourceFingerprint = await rt.deps.cipher.computeFingerprint(sourceKey);
                if (sourceFingerprint !== sourceSync.jar.keyFingerprint) {
                  copyWarning =
                    "Jar created, but items could not be copied because the source Jar key did not match.";
                } else {
                  if (copyTasks) {
                    const sourceQuests = await rt.codec.decryptQuests(
                      sourceKey,
                      sourceSync.quests,
                      sourceJarId,
                    );
                    for (const item of sourceQuests) {
                      const copiedQuestId = rt.deps.createId();
                      const encryptedPayload = await rt.deps.cipher.encryptJson(
                        rawKey,
                        questPayloadAad(copiedQuestId, created.jar.id),
                        item.payload,
                      );
                      await rt.deps.api.createQuest(
                        {
                          id: copiedQuestId,
                          encryptedPayload,
                          points: item.quest.points,
                          requiresApproval: item.quest.requiresApproval,
                          recurrence: item.quest.recurrence,
                        },
                        created.jar.id,
                      );
                    }
                  }
                  if (copyRules) {
                    const sourceRules = await rt.codec.decryptHouseRules(
                      sourceKey,
                      sourceSync.rules,
                      sourceJarId,
                    );
                    for (const item of sourceRules) {
                      const copiedRuleId = rt.deps.createId();
                      const encryptedPayload = await rt.deps.cipher.encryptJson(
                        rawKey,
                        rulePayloadAad(copiedRuleId, created.jar.id),
                        item.payload,
                      );
                      await rt.deps.api.createHouseRule(
                        {
                          id: copiedRuleId,
                          encryptedPayload,
                          defaultBonusPoints: item.rule.defaultBonusPoints,
                          defaultDeductionPoints: item.rule.defaultDeductionPoints,
                        },
                        created.jar.id,
                      );
                    }
                  }
                  if (copyRewards) {
                    const sourceRewards = await rt.codec.decryptRewards(
                      sourceKey,
                      sourceSync.rewards.filter((reward) => reward.active),
                      sourceJarId,
                    );
                    for (const item of sourceRewards) {
                      const copiedRewardId = rt.deps.createId();
                      const encryptedPayload = await rt.deps.cipher.encryptJson(
                        rawKey,
                        rewardPayloadAad(copiedRewardId, created.jar.id),
                        item.payload,
                      );
                      await rt.deps.api.createReward(
                        {
                          id: copiedRewardId,
                          encryptedPayload,
                          cost: item.reward.cost,
                          stockRemaining: item.reward.stockRemaining,
                          cooldownHours: item.reward.cooldownHours,
                        },
                        created.jar.id,
                      );
                    }
                  }
                }
              }
            } catch (_copyError) {
              copyWarning =
                "Jar created, but some items could not be copied from the source Jar. You can add them manually.";
            }
          }
        }

        rt.deps.offlineCache.saveActiveJarId(created.jar.id);
        await rt.resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: true,
          preferredJarId: created.jar.id,
        });
        if (epoch === rt.getRequestEpoch() && copyWarning !== null) {
          rt.setState({ errorMessage: copyWarning });
        }
        return { jarId: created.jar.id, backupCode };
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to create Jar.") });
        }
        return null;
      } finally {
        rt.endBusy();
      }
    },

    async setJarArchived(jarId: string, archived: boolean): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.member === null) {
        return false;
      }
      if (!rt.guardNotPreviewing()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Updating Jar status requires an internet connection." });
        return false;
      }
      const member = snapshot.member;
      const epoch = rt.nextEpoch();
      rt.beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await rt.deps.api.archiveJar(jarId, archived);
        if (archived && jarId === rt.getState().activeJarId) {
          rt.setState({ undoableAdjustment: null });
        }
        await rt.resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: false,
          preferredJarId: rt.getState().activeJarId,
        });
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({
            savedNotice: archived ? "Jar archived as read-only." : "Jar restored.",
          });
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({
            errorMessage: errorText(
              error,
              archived ? "Failed to archive Jar." : "Failed to restore Jar.",
            ),
          });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async deleteJar(jarId: string): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.member === null) {
        return false;
      }
      if (!rt.guardNotPreviewing()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Deleting a Jar requires an internet connection." });
        return false;
      }
      const member = snapshot.member;
      const epoch = rt.nextEpoch();
      rt.beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await rt.deps.api.deleteJar(jarId);
        await Promise.all([
          rt.clearJarKey(member, jarId),
          rt.deps.offlineCache.clear(jarDataScopeFor(member, jarId)),
          rt.deps.offlineQueue.clear(jarDataScopeFor(member, jarId)),
        ]);
        const current = rt.getState();
        const remaining = current.jars.filter((item) => item.jar.id !== jarId);
        const nextPreferred =
          current.activeJarId === jarId
            ? (remaining.find((item) => item.jar.status === "active")?.jar.id ??
              remaining[0]?.jar.id ??
              PRIMARY_JAR_ID)
            : current.activeJarId;
        await rt.resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: true,
          preferredJarId: nextPreferred,
        });
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ savedNotice: "Jar deleted." });
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to delete Jar.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async addCoOrganizer(
      jarId: string,
      input: { readonly memberId?: string; readonly email?: string },
    ): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.member === null) {
        return false;
      }
      if (!rt.guardNotPreviewing()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Adding a Co-Organizer requires an internet connection." });
        return false;
      }
      const member = snapshot.member;
      const epoch = rt.nextEpoch();
      rt.beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await rt.deps.api.addJarMember(jarId, input);
        await rt.resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: false,
          preferredJarId: rt.getState().activeJarId,
        });
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ savedNotice: "Co-Organizer added." });
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to add Co-Organizer.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async removeCoOrganizer(jarId: string, memberId: string): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.member === null) {
        return false;
      }
      if (!rt.guardNotPreviewing()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Removing a Co-Organizer requires an internet connection." });
        return false;
      }
      const member = snapshot.member;
      const epoch = rt.nextEpoch();
      rt.beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await rt.deps.api.removeJarMember(jarId, memberId);
        await rt.resolveAndApplySync(member, epoch, {
          clearCollectionsWhenNotReady: false,
          preferredJarId: rt.getState().activeJarId,
        });
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ savedNotice: "Co-Organizer removed." });
        }
        return true;
      } catch (error) {
        if (epoch === rt.getRequestEpoch()) {
          rt.setState({ errorMessage: errorText(error, "Failed to remove Co-Organizer.") });
        }
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async loadInstanceMembers(): Promise<void> {
      const snapshot = rt.getState();
      if (
        snapshot.member === null ||
        (snapshot.member.isAdmin !== true && snapshot.member.canCreateJars !== true)
      ) {
        return;
      }
      rt.setState({ loadingMembers: true });
      try {
        const dto = await rt.deps.api.listMembers();
        rt.setState({ instanceMembers: dto.members });
      } catch (error) {
        rt.setState({ errorMessage: errorText(error, "Failed to load members.") });
      } finally {
        rt.setState({ loadingMembers: false });
      }
    },

    async inviteInstanceMember(input: {
      readonly email: string;
      readonly canCreateJars?: boolean;
    }): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.member === null) {
        return false;
      }
      if (!rt.guardNotPreviewing()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Inviting a member requires an internet connection." });
        return false;
      }
      rt.beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await rt.deps.api.inviteMember(input);
        const dto = await rt.deps.api.listMembers();
        rt.setState({
          instanceMembers: dto.members,
          savedNotice: "Member invited.",
        });
        return true;
      } catch (error) {
        rt.setState({ errorMessage: errorText(error, "Failed to invite member.") });
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async setMemberCanCreateJars(memberId: string, canCreateJars: boolean): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.member === null) {
        return false;
      }
      if (!rt.guardNotPreviewing()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Updating permissions requires an internet connection." });
        return false;
      }
      rt.beginBusy({ errorMessage: null, savedNotice: null });
      try {
        const updated = await rt.deps.api.updateMemberPermissions(memberId, { canCreateJars });
        rt.setState({
          instanceMembers: rt
            .getState()
            .instanceMembers.map((item) => (item.id === updated.member.id ? updated.member : item)),
          savedNotice: "Permissions updated.",
        });
        return true;
      } catch (error) {
        rt.setState({ errorMessage: errorText(error, "Failed to update permissions.") });
        return false;
      } finally {
        rt.endBusy();
      }
    },

    async revokeInstanceMember(memberId: string): Promise<boolean> {
      const snapshot = rt.getState();
      if (snapshot.member === null) {
        return false;
      }
      if (!rt.guardNotPreviewing()) {
        return false;
      }
      if (snapshot.isOffline || !rt.deps.onlineStatus.isOnline()) {
        rt.setState({ errorMessage: "Revoking a member requires an internet connection." });
        return false;
      }
      const member = snapshot.member;
      rt.beginBusy({ errorMessage: null, savedNotice: null });
      try {
        await rt.deps.api.revokeMember(memberId);
        const dto = await rt.deps.api.listMembers();
        rt.setState({
          instanceMembers: dto.members,
          savedNotice: "Member access revoked.",
        });
        await rt.refreshJarsList(member, dto.members);
        return true;
      } catch (error) {
        rt.setState({ errorMessage: errorText(error, "Failed to revoke member.") });
        return false;
      } finally {
        rt.endBusy();
      }
    },
  };
}
