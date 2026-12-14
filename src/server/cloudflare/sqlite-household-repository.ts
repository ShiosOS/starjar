import * as v from "valibot";
import type {
  HouseholdRepository,
  HouseholdUnitOfWork,
  MultiJarRepository,
  MultiJarUnitOfWork,
  StoredIdempotencyRecord,
} from "../use-cases/household-repository";
import type {
  ActivityEntry,
  ActivityReaction,
  NewActivityEntry,
} from "../../shared/domain/activity/activity-entry";
import { Household } from "../../shared/domain/household/household";
import {
  otherMemberSlot,
  parseMemberSlot,
  type MemberSlot,
} from "../../shared/domain/household/member-slot";
import {
  assignerSlotForJar,
  parseJarRole,
  PRIMARY_JAR_ID,
  type InstanceMember,
  type JarMember,
  type JarSnapshot,
  type JarSummary,
  type MemberId,
} from "../../shared/domain/jars/jar";
import type { PushSubscriptionRecord } from "../../shared/domain/notifications/notification-event";
import type { Quest } from "../../shared/domain/quests/quest";
import type { Redemption } from "../../shared/domain/rewards/redemption";
import type { Reward } from "../../shared/domain/rewards/reward";
import type { HouseRule } from "../../shared/domain/rules/house-rule";
import { DomainError } from "../../shared/domain/shared/errors";
import type { CustomThemeSnapshot } from "../../shared/domain/themes/custom-theme";
import { cipherEnvelopeSchema } from "../../shared/contracts/wire-schemas";
import {
  loadReactionsByEntryIds,
  mapActivityRow,
  mapCustomThemeRow,
  mapHouseRuleRow,
  mapJarMemberRow,
  mapJarRow,
  mapMemberRow,
  mapPushSubscriptionRow,
  mapQuestRow,
  mapRedemptionRow,
  mapRewardRow,
  type ActivityEntryRow,
  type CountRow,
  type CustomThemeRow,
  type HouseRuleRow,
  type IdempotencyRow,
  type JarMemberRow,
  type JarRow,
  type JarWithRoleRow,
  type MaxSortRow,
  type MemberRow,
  type PushSubscriptionRow,
  type QuestRow,
  type RedemptionRow,
  type RewardRow,
} from "./sqlite-mappers";
import { ensureMigratedSchema, JAR_PARTITIONED_TABLES } from "./sqlite-migrations";

export class SqliteHouseholdUnitOfWork implements MultiJarUnitOfWork {
  readonly #storage: DurableObjectStorage;
  #schemaReady = false;
  #inTransaction = false;

  public constructor(storage: DurableObjectStorage) {
    this.#storage = storage;
  }

  public ensureSchema(): void {
    if (this.#schemaReady) {
      return;
    }
    ensureMigratedSchema(this.#storage.sql, (fn) => {
      this.#withTransaction(fn);
    });
    this.#schemaReady = true;
  }

  public run<T>(work: (repository: HouseholdRepository) => T): T {
    return this.forJar(PRIMARY_JAR_ID).run(work);
  }

  public forJar(jarId: string, actorMemberId?: MemberId): HouseholdUnitOfWork {
    return {
      run: <T>(work: (repository: HouseholdRepository) => T): T => {
        this.ensureSchema();
        return this.#withTransaction(() =>
          work(this.#createJarRepository(this.#storage.sql, jarId, actorMemberId)),
        );
      },
    };
  }

  public runMultiJar<T>(work: (repository: MultiJarRepository) => T): T {
    this.ensureSchema();
    return this.#withTransaction(() => work(this.#createMultiJarRepository(this.#storage.sql)));
  }

  #withTransaction<T>(work: () => T): T {
    if (this.#inTransaction) {
      return work();
    }
    this.#inTransaction = true;
    try {
      return this.#storage.transactionSync(work);
    } finally {
      this.#inTransaction = false;
    }
  }

  #createMultiJarRepository(sql: SqlStorage): MultiJarRepository {
    const loadJarMembers = (jarId: string): readonly JarMember[] => {
      const rows = sql
        .exec<JarMemberRow>(
          `SELECT jar_id, member_id, role, created_at
           FROM jar_members
           WHERE jar_id = ?
           ORDER BY created_at ASC, member_id ASC`,
          jarId,
        )
        .toArray();
      return rows.map(mapJarMemberRow);
    };

    const countPendingApprovals = (jarId: string): number => {
      const pendingQuests = sql
        .exec<CountRow>(
          "SELECT COUNT(*) AS count FROM quests WHERE jar_id = ? AND status = 'pending_approval'",
          jarId,
        )
        .one().count;
      const pendingRedemptions = sql
        .exec<CountRow>(
          "SELECT COUNT(*) AS count FROM redemptions WHERE jar_id = ? AND status = 'pending'",
          jarId,
        )
        .one().count;
      return pendingQuests + pendingRedemptions;
    };

    return {
      listMembers(includeRevoked: boolean): readonly InstanceMember[] {
        const rows = includeRevoked
          ? sql
              .exec<MemberRow>(
                `SELECT id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
                 FROM members
                 ORDER BY created_at ASC, id ASC`,
              )
              .toArray()
          : sql
              .exec<MemberRow>(
                `SELECT id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
                 FROM members
                 WHERE revoked_at IS NULL
                 ORDER BY created_at ASC, id ASC`,
              )
              .toArray();
        return rows.map(mapMemberRow);
      },

      getMemberById(id: MemberId): InstanceMember | null {
        const row = sql
          .exec<MemberRow>(
            `SELECT id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
             FROM members
             WHERE id = ?`,
            id,
          )
          .toArray()[0];
        return row === undefined ? null : mapMemberRow(row);
      },

      getMemberByEmail(email: string): InstanceMember | null {
        const row = sql
          .exec<MemberRow>(
            `SELECT id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
             FROM members
             WHERE email = ?`,
            email,
          )
          .toArray()[0];
        return row === undefined ? null : mapMemberRow(row);
      },

      saveMember(member: InstanceMember): void {
        sql.exec(
          `INSERT INTO members (
             id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             email = excluded.email,
             is_admin = excluded.is_admin,
             can_create_jars = excluded.can_create_jars,
             invited_by = excluded.invited_by,
             revoked_at = excluded.revoked_at`,
          member.id,
          member.email,
          member.isAdmin ? 1 : 0,
          member.canCreateJars ? 1 : 0,
          member.invitedBy,
          member.createdAt,
          member.revokedAt,
        );
      },

      countActiveAdmins(): number {
        return sql
          .exec<CountRow>(
            "SELECT COUNT(*) AS count FROM members WHERE is_admin = 1 AND revoked_at IS NULL",
          )
          .one().count;
      },

      listJarsForMember(memberId: MemberId): readonly JarSummary[] {
        const rows = sql
          .exec<JarWithRoleRow>(
            `SELECT j.id, j.owner_member_id, j.earner_member_id, j.assigner_slot, j.balance,
                    j.key_fingerprint, j.encrypted_profile, j.timezone, j.status, j.paused_at,
                    j.pinned_reward_id, j.version, j.created_at, j.updated_at, jm.role AS caller_role
             FROM jars j
             INNER JOIN jar_members jm ON jm.jar_id = j.id
             WHERE jm.member_id = ?
             ORDER BY j.created_at ASC, j.id ASC`,
            memberId,
          )
          .toArray();
        return rows.map((row) => {
          const role = parseJarRole(row.caller_role);
          if (role === null) {
            throw new Error(`Corrupted role in jar_members: ${row.caller_role}`);
          }
          const jar = mapJarRow(row);
          return {
            jar,
            role,
            members: loadJarMembers(jar.id),
            pendingApprovalsCount: countPendingApprovals(jar.id),
          };
        });
      },

      getJar(jarId: string): JarSnapshot | null {
        const row = sql
          .exec<JarRow>(
            `SELECT id, owner_member_id, earner_member_id, assigner_slot, balance, key_fingerprint,
                    encrypted_profile, timezone, status, paused_at, pinned_reward_id,
                    version, created_at, updated_at
             FROM jars
             WHERE id = ?`,
            jarId,
          )
          .toArray()[0];
        return row === undefined ? null : mapJarRow(row);
      },

      saveJar(jar: JarSnapshot): void {
        const assignerSlot = assignerSlotForJar(jar);
        sql.exec(
          `INSERT INTO jars (
             id, owner_member_id, earner_member_id, assigner_slot, balance, key_fingerprint,
             encrypted_profile, timezone, status, paused_at, pinned_reward_id,
             version, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             owner_member_id = excluded.owner_member_id,
             earner_member_id = excluded.earner_member_id,
             assigner_slot = excluded.assigner_slot,
             balance = excluded.balance,
             key_fingerprint = excluded.key_fingerprint,
             encrypted_profile = excluded.encrypted_profile,
             timezone = excluded.timezone,
             status = excluded.status,
             paused_at = excluded.paused_at,
             pinned_reward_id = excluded.pinned_reward_id,
             version = excluded.version,
             updated_at = excluded.updated_at`,
          jar.id,
          jar.ownerMemberId,
          jar.earnerMemberId,
          assignerSlot,
          jar.balance,
          jar.keyFingerprint,
          JSON.stringify(jar.encryptedProfile),
          jar.timezone,
          jar.status,
          jar.pausedAt,
          jar.pinnedRewardId,
          jar.version,
          jar.createdAt,
          jar.updatedAt,
        );
      },

      deleteJar(jarId: string): boolean {
        const existing = sql
          .exec<{ id: string }>("SELECT id FROM jars WHERE id = ?", jarId)
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM activity_reactions WHERE jar_id = ?", jarId);
        sql.exec("DELETE FROM idempotency_keys WHERE jar_id = ?", jarId);
        for (const table of JAR_PARTITIONED_TABLES) {
          sql.exec(`DELETE FROM ${table} WHERE jar_id = ?`, jarId);
        }
        sql.exec("DELETE FROM jar_members WHERE jar_id = ?", jarId);
        sql.exec("DELETE FROM jars WHERE id = ?", jarId);
        return true;
      },

      listJarMembers: loadJarMembers,

      getJarMember(jarId: string, memberId: MemberId): JarMember | null {
        const row = sql
          .exec<JarMemberRow>(
            `SELECT jar_id, member_id, role, created_at
             FROM jar_members
             WHERE jar_id = ? AND member_id = ?`,
            jarId,
            memberId,
          )
          .toArray()[0];
        return row === undefined ? null : mapJarMemberRow(row);
      },

      saveJarMember(member: JarMember): void {
        sql.exec(
          `INSERT INTO jar_members (jar_id, member_id, role, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(jar_id, member_id) DO UPDATE SET
             role = excluded.role`,
          member.jarId,
          member.memberId,
          member.role,
          member.createdAt,
        );
      },

      deleteJarMember(jarId: string, memberId: MemberId): boolean {
        const existing = sql
          .exec<{ member_id: string }>(
            "SELECT member_id FROM jar_members WHERE jar_id = ? AND member_id = ?",
            jarId,
            memberId,
          )
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM jar_members WHERE jar_id = ? AND member_id = ?", jarId, memberId);
        return true;
      },

      swapJarOwnerAndEarner(jarId: string, nowMs: number): void {
        const row = sql
          .exec<{ owner_member_id: string; earner_member_id: string }>(
            "SELECT owner_member_id, earner_member_id FROM jars WHERE id = ?",
            jarId,
          )
          .toArray()[0];
        if (row === undefined) {
          return;
        }
        const nextOwner = row.earner_member_id;
        const nextEarner = row.owner_member_id;
        sql.exec(
          `UPDATE jars
           SET owner_member_id = ?, earner_member_id = ?, updated_at = ?
           WHERE id = ?`,
          nextOwner,
          nextEarner,
          nowMs,
          jarId,
        );
        sql.exec(
          "UPDATE jar_members SET role = 'earner' WHERE jar_id = ? AND member_id = ?",
          jarId,
          nextEarner,
        );
        sql.exec(
          "UPDATE jar_members SET role = 'owner' WHERE jar_id = ? AND member_id = ?",
          jarId,
          nextOwner,
        );
      },

      listPushSubscriptionsForMembers(
        memberIds: readonly MemberId[],
      ): readonly PushSubscriptionRecord[] {
        const uniqueIds = Array.from(new Set(memberIds));
        if (uniqueIds.length === 0) {
          return [];
        }
        const placeholders = uniqueIds.map(() => "?").join(", ");
        const rows = sql
          .exec<PushSubscriptionRow>(
            `SELECT id, member_slot, member_id, endpoint, p256dh, auth, enabled_events, muted_jar_ids,
                    quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
             FROM push_subscriptions
             WHERE member_id IN (${placeholders})
             ORDER BY created_at ASC`,
            ...uniqueIds,
          )
          .toArray();
        return rows.map(mapPushSubscriptionRow);
      },

      deletePushSubscriptionsForMember(memberId: MemberId): void {
        sql.exec("DELETE FROM push_subscriptions WHERE member_id = ?", memberId);
      },

      removeCoOrganizerMemberships(memberId: MemberId): void {
        sql.exec("DELETE FROM jar_members WHERE member_id = ? AND role = 'organizer'", memberId);
      },
    };
  }

  #createJarRepository(
    sql: SqlStorage,
    jarId: string,
    actorMemberId?: MemberId,
  ): HouseholdRepository {
    const resolveActorId = (fallbackSlot: MemberSlot): string => actorMemberId ?? fallbackSlot;

    return {
      get(): Household | null {
        const row = sql
          .exec<JarRow>(
            `SELECT id, owner_member_id, earner_member_id, assigner_slot, balance, key_fingerprint,
                    encrypted_profile, timezone, status, paused_at, pinned_reward_id,
                    version, created_at, updated_at
             FROM jars
             WHERE id = ?`,
            jarId,
          )
          .toArray()[0];
        if (row === undefined) {
          return null;
        }
        const encryptedProfile = v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_profile));
        return Household.rehydrate({
          assignerSlot: assignerSlotForJar({
            ownerMemberId: row.owner_member_id,
            assignerSlot: parseMemberSlot(row.assigner_slot) ?? undefined,
          }),
          balance: row.balance,
          keyFingerprint: row.key_fingerprint,
          encryptedProfile,
          timezone: row.timezone,
          pausedAt: row.paused_at,
          pinnedRewardId: row.pinned_reward_id,
          version: row.version,
          updatedAt: row.updated_at,
        });
      },

      save(household: Household): void {
        const snapshot = household.toSnapshot();
        const existing = sql
          .exec<{ id: string }>("SELECT id FROM jars WHERE id = ?", jarId)
          .toArray()[0];

        if (existing === undefined) {
          const ownerMemberId = snapshot.assignerSlot;
          const earnerMemberId = otherMemberSlot(snapshot.assignerSlot);
          sql.exec(
            `INSERT INTO jars (
               id, owner_member_id, earner_member_id, assigner_slot, balance, key_fingerprint,
               encrypted_profile, timezone, status, paused_at, pinned_reward_id, version,
               created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
            jarId,
            ownerMemberId,
            earnerMemberId,
            snapshot.assignerSlot,
            snapshot.balance,
            snapshot.keyFingerprint,
            JSON.stringify(snapshot.encryptedProfile),
            snapshot.timezone,
            snapshot.pausedAt,
            snapshot.pinnedRewardId,
            snapshot.version,
            snapshot.updatedAt,
            snapshot.updatedAt,
          );
          sql.exec(
            `INSERT OR IGNORE INTO jar_members (jar_id, member_id, role, created_at)
             VALUES (?, ?, 'owner', ?), (?, ?, 'earner', ?)`,
            jarId,
            ownerMemberId,
            snapshot.updatedAt,
            jarId,
            earnerMemberId,
            snapshot.updatedAt,
          );
          return;
        }

        sql.exec(
          `UPDATE jars
           SET assigner_slot = ?,
               balance = ?,
               key_fingerprint = ?,
               encrypted_profile = ?,
               timezone = ?,
               paused_at = ?,
               pinned_reward_id = ?,
               version = ?,
               updated_at = ?
           WHERE id = ?`,
          snapshot.assignerSlot,
          snapshot.balance,
          snapshot.keyFingerprint,
          JSON.stringify(snapshot.encryptedProfile),
          snapshot.timezone,
          snapshot.pausedAt,
          snapshot.pinnedRewardId,
          snapshot.version,
          snapshot.updatedAt,
          jarId,
        );
      },

      appendActivity(entry: NewActivityEntry): ActivityEntry {
        const duplicate = sql
          .exec<{ id: string }>(
            "SELECT id FROM activity_entries WHERE jar_id = ? AND id = ?",
            jarId,
            entry.id,
          )
          .toArray();
        if (duplicate.length > 0) {
          throw new DomainError(
            "INVALID_STATE_TRANSITION",
            "An activity entry with this ID already exists.",
          );
        }
        const resolvedActorMemberId = entry.actorMemberId ?? resolveActorId(entry.actorSlot);
        const rows = sql
          .exec<ActivityEntryRow>(
            `INSERT INTO activity_entries (
               id, jar_id, entry_type, delta, balance_after, actor_slot, actor_member_id,
               ref_id, encrypted_meta, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             RETURNING seq, id, entry_type, delta, balance_after, actor_slot, actor_member_id,
                       ref_id, encrypted_meta, created_at`,
            entry.id,
            jarId,
            entry.entryType,
            entry.delta,
            entry.balanceAfter,
            entry.actorSlot,
            resolvedActorMemberId,
            entry.refId,
            entry.encryptedMeta === null ? null : JSON.stringify(entry.encryptedMeta),
            entry.createdAt,
          )
          .toArray();
        const inserted = rows[0];
        if (inserted === undefined) {
          throw new Error("Failed to insert activity entry.");
        }
        return mapActivityRow(inserted, []);
      },

      listActivity(limit: number, beforeSeq?: number): readonly ActivityEntry[] {
        const rows =
          beforeSeq !== undefined
            ? sql
                .exec<ActivityEntryRow>(
                  `SELECT seq, id, entry_type, delta, balance_after, actor_slot, actor_member_id,
                          ref_id, encrypted_meta, created_at
                   FROM activity_entries
                   WHERE jar_id = ? AND seq < ?
                   ORDER BY seq DESC
                   LIMIT ?`,
                  jarId,
                  beforeSeq,
                  limit,
                )
                .toArray()
            : sql
                .exec<ActivityEntryRow>(
                  `SELECT seq, id, entry_type, delta, balance_after, actor_slot, actor_member_id,
                          ref_id, encrypted_meta, created_at
                   FROM activity_entries
                   WHERE jar_id = ?
                   ORDER BY seq DESC
                   LIMIT ?`,
                  jarId,
                  limit,
                )
                .toArray();
        const reactionsByEntryId = loadReactionsByEntryIds(
          sql,
          jarId,
          rows.map((row) => row.id),
        );
        return rows.map((row) => mapActivityRow(row, reactionsByEntryId.get(row.id) ?? []));
      },

      getActivityEntry(id: string): ActivityEntry | null {
        const rows = sql
          .exec<ActivityEntryRow>(
            `SELECT seq, id, entry_type, delta, balance_after, actor_slot, actor_member_id,
                    ref_id, encrypted_meta, created_at
             FROM activity_entries
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        if (row === undefined) {
          return null;
        }
        const reactionsByEntryId = loadReactionsByEntryIds(sql, jarId, [row.id]);
        return mapActivityRow(row, reactionsByEntryId.get(row.id) ?? []);
      },

      hasReversalForEntry(targetEntryId: string): boolean {
        const rows = sql
          .exec<{ id: string }>(
            `SELECT id
             FROM activity_entries
             WHERE jar_id = ? AND ref_id = ? AND entry_type IN ('bonus_awarded', 'points_deducted')
             LIMIT 1`,
            jarId,
            targetEntryId,
          )
          .toArray();
        return rows.length > 0;
      },

      setActivityReaction(
        entryId: string,
        memberSlot: MemberSlot,
        reaction: ActivityReaction | null,
        nowMs: number,
      ): void {
        const memberId = resolveActorId(memberSlot);
        if (reaction === null) {
          sql.exec(
            `DELETE FROM activity_reactions
             WHERE jar_id = ? AND entry_id = ? AND member_id = ?`,
            jarId,
            entryId,
            memberId,
          );
          return;
        }
        sql.exec(
          `INSERT INTO activity_reactions (jar_id, entry_id, member_id, member_slot, reaction, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, entry_id, member_id) DO UPDATE SET
             member_slot = excluded.member_slot,
             reaction = excluded.reaction,
             updated_at = excluded.updated_at`,
          jarId,
          entryId,
          memberId,
          memberSlot,
          reaction,
          nowMs,
        );
      },

      listQuests(includeArchived = false): readonly Quest[] {
        const rows = includeArchived
          ? sql
              .exec<QuestRow>(
                `SELECT id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
                        status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
                        pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
                 FROM quests
                 WHERE jar_id = ?
                 ORDER BY sort_order ASC, created_at ASC`,
                jarId,
              )
              .toArray()
          : sql
              .exec<QuestRow>(
                `SELECT id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
                        status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
                        pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
                 FROM quests
                 WHERE jar_id = ? AND status != 'archived'
                 ORDER BY sort_order ASC, created_at ASC`,
                jarId,
              )
              .toArray();
        return rows.map(mapQuestRow);
      },

      getQuest(id: string): Quest | null {
        const rows = sql
          .exec<QuestRow>(
            `SELECT id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
                    status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
                    pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
             FROM quests
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapQuestRow(row);
      },

      saveQuest(quest: Quest): void {
        const s = quest.toSnapshot();
        sql.exec(
          `INSERT INTO quests (
             id, jar_id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
             status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
             pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             points = excluded.points,
             requires_approval = excluded.requires_approval,
             recurrence_type = excluded.recurrence_type,
             recurrence_config = excluded.recurrence_config,
             status = excluded.status,
             current_cycle_key = excluded.current_cycle_key,
             streak_count = excluded.streak_count,
             last_completed_cycle = excluded.last_completed_cycle,
             pending_submission_id = excluded.pending_submission_id,
             pending_note_enc = excluded.pending_note_enc,
             last_rejection_note_enc = excluded.last_rejection_note_enc,
             last_approval_note_enc = excluded.last_approval_note_enc,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at`,
          s.id,
          jarId,
          JSON.stringify(s.encryptedPayload),
          s.points,
          s.requiresApproval ? 1 : 0,
          s.recurrence.type,
          JSON.stringify(s.recurrence),
          s.status,
          s.currentCycleKey,
          s.streakCount,
          s.lastCompletedCycle,
          s.pendingSubmissionId,
          s.pendingNoteEnc === null ? null : JSON.stringify(s.pendingNoteEnc),
          s.lastRejectionNoteEnc === null ? null : JSON.stringify(s.lastRejectionNoteEnc),
          s.lastApprovalNoteEnc === null ? null : JSON.stringify(s.lastApprovalNoteEnc),
          s.sortOrder,
          s.createdAt,
          s.updatedAt,
        );
      },

      nextQuestSortOrder(): number {
        const row = sql
          .exec<MaxSortRow>(
            "SELECT MAX(sort_order) AS max_sort FROM quests WHERE jar_id = ?",
            jarId,
          )
          .one();
        return row.max_sort === null ? 1 : row.max_sort + 1;
      },

      listHouseRules(): readonly HouseRule[] {
        const rows = sql
          .exec<HouseRuleRow>(
            `SELECT id, encrypted_payload, default_bonus_points, default_deduction_points,
                    sort_order, created_at, updated_at
             FROM house_rules
             WHERE jar_id = ?
             ORDER BY sort_order ASC, created_at ASC`,
            jarId,
          )
          .toArray();
        return rows.map(mapHouseRuleRow);
      },

      getHouseRule(id: string): HouseRule | null {
        const rows = sql
          .exec<HouseRuleRow>(
            `SELECT id, encrypted_payload, default_bonus_points, default_deduction_points,
                    sort_order, created_at, updated_at
             FROM house_rules
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapHouseRuleRow(row);
      },

      saveHouseRule(rule: HouseRule): void {
        const s = rule.toSnapshot();
        sql.exec(
          `INSERT INTO house_rules (
             id, jar_id, encrypted_payload, default_bonus_points, default_deduction_points,
             sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             default_bonus_points = excluded.default_bonus_points,
             default_deduction_points = excluded.default_deduction_points,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at`,
          s.id,
          jarId,
          JSON.stringify(s.encryptedPayload),
          s.defaultBonusPoints,
          s.defaultDeductionPoints,
          s.sortOrder,
          s.createdAt,
          s.updatedAt,
        );
      },

      deleteHouseRule(id: string): boolean {
        const existing = sql
          .exec<{ id: string }>("SELECT id FROM house_rules WHERE id = ? AND jar_id = ?", id, jarId)
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM house_rules WHERE id = ? AND jar_id = ?", id, jarId);
        return true;
      },

      nextHouseRuleSortOrder(): number {
        const row = sql
          .exec<MaxSortRow>(
            "SELECT MAX(sort_order) AS max_sort FROM house_rules WHERE jar_id = ?",
            jarId,
          )
          .one();
        return row.max_sort === null ? 1 : row.max_sort + 1;
      },

      listRewards(includeInactive = false): readonly Reward[] {
        const rows = includeInactive
          ? sql
              .exec<RewardRow>(
                `SELECT id, encrypted_payload, cost, stock_remaining, cooldown_hours,
                        last_redeemed_at, active, sort_order, created_at, updated_at
                 FROM rewards
                 WHERE jar_id = ?
                 ORDER BY sort_order ASC, created_at ASC`,
                jarId,
              )
              .toArray()
          : sql
              .exec<RewardRow>(
                `SELECT id, encrypted_payload, cost, stock_remaining, cooldown_hours,
                        last_redeemed_at, active, sort_order, created_at, updated_at
                 FROM rewards
                 WHERE jar_id = ? AND active = 1
                 ORDER BY sort_order ASC, created_at ASC`,
                jarId,
              )
              .toArray();
        return rows.map(mapRewardRow);
      },

      getReward(id: string): Reward | null {
        const rows = sql
          .exec<RewardRow>(
            `SELECT id, encrypted_payload, cost, stock_remaining, cooldown_hours,
                    last_redeemed_at, active, sort_order, created_at, updated_at
             FROM rewards
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapRewardRow(row);
      },

      saveReward(reward: Reward): void {
        const s = reward.toSnapshot();
        sql.exec(
          `INSERT INTO rewards (
             id, jar_id, encrypted_payload, cost, stock_remaining, cooldown_hours,
             last_redeemed_at, active, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             cost = excluded.cost,
             stock_remaining = excluded.stock_remaining,
             cooldown_hours = excluded.cooldown_hours,
             last_redeemed_at = excluded.last_redeemed_at,
             active = excluded.active,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at`,
          s.id,
          jarId,
          JSON.stringify(s.encryptedPayload),
          s.cost,
          s.stockRemaining,
          s.cooldownHours,
          s.lastRedeemedAt,
          s.active ? 1 : 0,
          s.sortOrder,
          s.createdAt,
          s.updatedAt,
        );
      },

      nextRewardSortOrder(): number {
        const row = sql
          .exec<MaxSortRow>(
            "SELECT MAX(sort_order) AS max_sort FROM rewards WHERE jar_id = ?",
            jarId,
          )
          .one();
        return row.max_sort === null ? 1 : row.max_sort + 1;
      },

      listRedemptions(limit = 50): readonly Redemption[] {
        const rows = sql
          .exec<RedemptionRow>(
            `SELECT id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
                    redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
             FROM redemptions
             WHERE jar_id = ?
             ORDER BY created_at DESC
             LIMIT ?`,
            jarId,
            limit,
          )
          .toArray();
        return rows.map(mapRedemptionRow);
      },

      getRedemption(id: string): Redemption | null {
        const rows = sql
          .exec<RedemptionRow>(
            `SELECT id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
                    redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
             FROM redemptions
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapRedemptionRow(row);
      },

      saveRedemption(redemption: Redemption): void {
        const s = redemption.toSnapshot();
        const redeemedByMemberId = s.redeemedByMemberId ?? resolveActorId(s.redeemedBy);
        sql.exec(
          `INSERT INTO redemptions (
             id, jar_id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
             redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             status = excluded.status,
             resolved_note_enc = excluded.resolved_note_enc,
             resolved_at = excluded.resolved_at`,
          s.id,
          jarId,
          s.rewardId,
          JSON.stringify(s.encryptedSnapshot),
          s.cost,
          s.status,
          s.redeemedBy,
          redeemedByMemberId,
          s.resolvedNoteEnc === null ? null : JSON.stringify(s.resolvedNoteEnc),
          s.createdAt,
          s.resolvedAt,
        );
      },

      listCustomThemes(): CustomThemeSnapshot[] {
        const rows = sql
          .exec<CustomThemeRow>(
            `SELECT id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
             FROM custom_themes
             WHERE jar_id = ?
             ORDER BY created_at ASC, id ASC`,
            jarId,
          )
          .toArray();
        return rows.map(mapCustomThemeRow);
      },

      getCustomTheme(id: string): CustomThemeSnapshot | null {
        const rows = sql
          .exec<CustomThemeRow>(
            `SELECT id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
             FROM custom_themes
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapCustomThemeRow(row);
      },

      saveCustomTheme(theme: CustomThemeSnapshot): void {
        const createdByMemberId = theme.createdByMemberId ?? resolveActorId(theme.createdBy);
        sql.exec(
          `INSERT INTO custom_themes (
             id, jar_id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             updated_at = excluded.updated_at`,
          theme.id,
          jarId,
          JSON.stringify(theme.encryptedPayload),
          theme.createdBy,
          createdByMemberId,
          theme.createdAt,
          theme.updatedAt,
        );
      },

      deleteCustomTheme(id: string): boolean {
        const existing = sql
          .exec<{ id: string }>(
            "SELECT id FROM custom_themes WHERE id = ? AND jar_id = ?",
            id,
            jarId,
          )
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM custom_themes WHERE id = ? AND jar_id = ?", id, jarId);
        return true;
      },

      listPushSubscriptions(memberId?: MemberId): readonly PushSubscriptionRecord[] {
        const rows =
          memberId !== undefined
            ? sql
                .exec<PushSubscriptionRow>(
                  `SELECT id, member_slot, member_id, endpoint, p256dh, auth, enabled_events, muted_jar_ids,
                          quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
                   FROM push_subscriptions
                   WHERE member_id = ?
                   ORDER BY created_at ASC`,
                  memberId,
                )
                .toArray()
            : sql
                .exec<PushSubscriptionRow>(
                  `SELECT id, member_slot, member_id, endpoint, p256dh, auth, enabled_events, muted_jar_ids,
                          quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
                   FROM push_subscriptions
                   ORDER BY created_at ASC`,
                )
                .toArray();
        return rows.map(mapPushSubscriptionRow);
      },

      upsertPushSubscription(subscription: PushSubscriptionRecord): void {
        sql.exec(
          `INSERT INTO push_subscriptions (
             id, member_slot, member_id, endpoint, p256dh, auth, enabled_events, muted_jar_ids,
             quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(endpoint) DO UPDATE SET
             member_slot = excluded.member_slot,
             member_id = excluded.member_id,
             p256dh = excluded.p256dh,
             auth = excluded.auth,
             enabled_events = excluded.enabled_events,
             muted_jar_ids = excluded.muted_jar_ids,
             quiet_start_minutes = excluded.quiet_start_minutes,
             quiet_end_minutes = excluded.quiet_end_minutes,
             timezone = excluded.timezone,
             last_seen_at = excluded.last_seen_at`,
          subscription.id,
          subscription.memberSlot,
          subscription.memberId,
          subscription.endpoint,
          subscription.p256dh,
          subscription.auth,
          JSON.stringify(subscription.enabledEvents),
          JSON.stringify(subscription.mutedJarIds),
          subscription.quietStartMinutes,
          subscription.quietEndMinutes,
          subscription.timezone,
          subscription.createdAt,
          subscription.lastSeenAt,
        );
      },

      deletePushSubscription(endpoint: string, memberId?: MemberId): void {
        if (memberId !== undefined) {
          sql.exec(
            `DELETE FROM push_subscriptions WHERE endpoint = ? AND member_id = ?`,
            endpoint,
            memberId,
          );
          return;
        }
        sql.exec(`DELETE FROM push_subscriptions WHERE endpoint = ?`, endpoint);
      },

      getIdempotentResult(key: string, actor: MemberSlot): StoredIdempotencyRecord | null {
        const rows = sql
          .exec<IdempotencyRow>(
            `SELECT status_code, response_json
             FROM idempotency_keys
             WHERE jar_id = ? AND member_slot = ? AND key = ?`,
            jarId,
            resolveActorId(actor),
            key,
          )
          .toArray();
        const row = rows[0];
        if (row === undefined) {
          return null;
        }
        return { responseJson: row.response_json };
      },

      saveIdempotentResult(
        key: string,
        actor: MemberSlot,
        responseJson: string,
        nowMs: number,
      ): void {
        sql.exec(
          `INSERT OR IGNORE INTO idempotency_keys (jar_id, member_slot, key, status_code, response_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          jarId,
          resolveActorId(actor),
          key,
          0,
          responseJson,
          nowMs,
        );
      },

      pruneIdempotencyKeys(olderThanMs: number): void {
        sql.exec(`DELETE FROM idempotency_keys WHERE created_at < ?`, olderThanMs);
      },
    };
  }
}
