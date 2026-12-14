import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { SqliteHouseholdUnitOfWork } from "../../../src/server/cloudflare/sqlite-household-repository";
import { LATEST_SCHEMA_VERSION } from "../../../src/server/cloudflare/sqlite-migrations";

interface SchemaVersionRow extends Record<string, SqlStorageValue> {
  version: number;
}

interface NameRow extends Record<string, SqlStorageValue> {
  name: string;
}

interface TableSqlRow extends Record<string, SqlStorageValue> {
  sql: string | null;
}

interface QuestIdRow extends Record<string, SqlStorageValue> {
  id: string;
}

describe("Durable Object SQLite schema_migrations", () => {
  it("upgrades a fresh database from version 0 to latest and stays idempotent on repeated runs", async () => {
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("migrations-fresh"));
    const result = await runInDurableObject(stub, (_instance, state) => {
      const beforeTableCount = state.storage.sql
        .exec<NameRow>(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
        )
        .toArray().length;

      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      uow.ensureSchema();
      const afterFirst = state.storage.sql
        .exec<SchemaVersionRow>(
          "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
        )
        .one();

      // Re-instantiate unit of work to simulate cold Durable Object wake-up
      const uowReloaded = new SqliteHouseholdUnitOfWork(state.storage);
      uowReloaded.ensureSchema();
      const afterSecond = state.storage.sql
        .exec<SchemaVersionRow>(
          "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
        )
        .one();
      const appliedCount = state.storage.sql
        .exec<SchemaVersionRow>("SELECT version FROM schema_migrations ORDER BY version ASC")
        .toArray()
        .map((row) => row.version);

      const tables = state.storage.sql
        .exec<NameRow>(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC",
        )
        .toArray()
        .map((r) => r.name);

      return {
        beforeTableCount,
        afterFirst: afterFirst.version,
        afterSecond: afterSecond.version,
        appliedCount,
        tables,
      };
    });

    expect(result.beforeTableCount).toBe(0);
    expect(result.afterFirst).toBe(LATEST_SCHEMA_VERSION);
    expect(result.afterSecond).toBe(LATEST_SCHEMA_VERSION);
    expect(result.appliedCount).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(result.tables).toEqual(
      expect.arrayContaining([
        "activity_entries",
        "activity_reactions",
        "custom_themes",
        "house_rules",
        "household_state",
        "idempotency_keys",
        "jar_members",
        "jars",
        "members",
        "push_subscriptions",
        "quests",
        "redemptions",
        "rewards",
        "schema_migrations",
      ]),
    );
    expect(result.tables).not.toContain("makeups");
  });

  it("migrates a legacy v1 database (missing last_approval_note_enc, house_rules, makeups) without losing rows", async () => {
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("migrations-v1-upgrade"));
    const result = await runInDurableObject(stub, (_instance, state) => {
      // Simulate pre-v2 schema at schema_migrations version = 1
      state.storage.sql.exec(`
        CREATE TABLE schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at INTEGER NOT NULL
        );
        INSERT INTO schema_migrations (version, applied_at) VALUES (1, 1000);
        CREATE TABLE quests (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          points INTEGER NOT NULL CHECK (points > 0),
          requires_approval INTEGER NOT NULL DEFAULT 0,
          recurrence_type TEXT NOT NULL,
          recurrence_config TEXT NOT NULL,
          status TEXT NOT NULL,
          current_cycle_key TEXT NOT NULL,
          streak_count INTEGER NOT NULL DEFAULT 0,
          last_completed_cycle TEXT,
          pending_submission_id TEXT,
          pending_note_enc TEXT,
          last_rejection_note_enc TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO quests (
          id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
          status, current_cycle_key, streak_count, sort_order, created_at, updated_at
        ) VALUES (
          'legacy-q1', '{"v":1,"iv":"a","ct":"b"}', 10, 0, 'daily', '{"type":"daily"}',
          'open', '2026-11-30', 2, 1, 1000, 1000
        );
      `);

      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      uow.ensureSchema();

      const version = state.storage.sql
        .exec<SchemaVersionRow>(
          "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
        )
        .one();
      const questsTableSql =
        state.storage.sql
          .exec<TableSqlRow>(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'quests'",
          )
          .toArray()[0]?.sql ?? "";
      const preservedIds = state.storage.sql
        .exec<QuestIdRow>("SELECT id FROM quests")
        .toArray()
        .map((r) => r.id);
      const hasRules =
        state.storage.sql
          .exec<NameRow>(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'house_rules'",
          )
          .toArray().length === 1;
      const hasMakeups =
        state.storage.sql
          .exec<NameRow>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'makeups'")
          .toArray().length === 1;

      return {
        version: version.version,
        hasApprovalNoteCol: questsTableSql.includes("last_approval_note_enc"),
        preservedIds,
        hasRules,
        hasMakeups,
      };
    });

    expect(result.version).toBe(LATEST_SCHEMA_VERSION);
    expect(result.hasApprovalNoteCol).toBe(true);
    expect(result.preservedIds).toEqual(["legacy-q1"]);
    expect(result.hasRules).toBe(true);
    expect(result.hasMakeups).toBe(false);
  });

  it("migrates a v2 database to v4 adding paused_at, pinned_reward_id, push quiet hours, and activity_reactions without losing existing rows", async () => {
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("migrations-v2-upgrade"));
    const result = await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(`
        CREATE TABLE schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at INTEGER NOT NULL
        );
        INSERT INTO schema_migrations (version, applied_at) VALUES (1, 1000), (2, 1500);
        CREATE TABLE household_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          assigner_slot TEXT NOT NULL,
          balance INTEGER NOT NULL,
          key_fingerprint TEXT NOT NULL,
          encrypted_profile TEXT NOT NULL,
          timezone TEXT NOT NULL,
          version INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO household_state (
          id, assigner_slot, balance, key_fingerprint, encrypted_profile, timezone, version, updated_at
        ) VALUES (
          1, 'member_a', 42, '0123456789abcdef0123456789abcdef',
          '{"v":1,"iv":"aXY","ct":"Y3Q"}', 'America/Los_Angeles', 3, 2000
        );
        CREATE TABLE push_subscriptions (
          id TEXT PRIMARY KEY,
          member_slot TEXT NOT NULL,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          enabled_events TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL
        );
        INSERT INTO push_subscriptions (
          id, member_slot, endpoint, p256dh, auth, enabled_events, created_at, last_seen_at
        ) VALUES (
          'sub-v2', 'member_b', 'https://push.example.com/v2', 'key-p256dh', 'key-auth',
          '["quest_approved"]', 1500, 1500
        );
      `);

      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      return uow.run((repo) => {
        const version = state.storage.sql
          .exec<SchemaVersionRow>(
            "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
          )
          .one();
        const household = repo.get()?.toSnapshot() ?? null;
        const subscriptions = repo.listPushSubscriptions();
        return {
          version: version.version,
          household,
          subscriptions,
        };
      });
    });

    expect(result.version).toBe(LATEST_SCHEMA_VERSION);
    expect(result.household?.balance).toBe(42);
    expect(result.household?.pausedAt).toBeNull();
    expect(result.household?.pinnedRewardId).toBeNull();
    expect(result.subscriptions).toHaveLength(1);
    expect(result.subscriptions[0]).toMatchObject({
      id: "sub-v2",
      endpoint: "https://push.example.com/v2",
      quietStartMinutes: null,
      quietEndMinutes: null,
      timezone: null,
    });
  });

  it("migrates a v3 database to v4 adding pinned_reward_id and activity_reactions without losing rows", async () => {
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("migrations-v3-upgrade"));
    const result = await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(`
        CREATE TABLE schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at INTEGER NOT NULL
        );
        INSERT INTO schema_migrations (version, applied_at) VALUES (1, 1000), (2, 1500), (3, 2000);
        CREATE TABLE household_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          assigner_slot TEXT NOT NULL,
          balance INTEGER NOT NULL,
          key_fingerprint TEXT NOT NULL,
          encrypted_profile TEXT NOT NULL,
          timezone TEXT NOT NULL,
          paused_at INTEGER,
          version INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO household_state (
          id, assigner_slot, balance, key_fingerprint, encrypted_profile, timezone, paused_at, version, updated_at
        ) VALUES (
          1, 'member_b', 88, '0123456789abcdef0123456789abcdef',
          '{"v":1,"iv":"aXY","ct":"Y3Q"}', 'UTC', 2500, 7, 3000
        );
        CREATE TABLE activity_entries (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT NOT NULL UNIQUE,
          entry_type TEXT NOT NULL,
          delta INTEGER NOT NULL,
          balance_after INTEGER NOT NULL,
          actor_slot TEXT NOT NULL,
          ref_id TEXT,
          encrypted_meta TEXT,
          created_at INTEGER NOT NULL
        );
        INSERT INTO activity_entries (
          id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at
        ) VALUES (
          'entry-v3', 'bonus_awarded', 15, 88, 'member_b', NULL, NULL, 2900
        );
      `);

      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      return uow.run((repo) => {
        const version = state.storage.sql
          .exec<SchemaVersionRow>(
            "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
          )
          .one();
        const household = repo.get()?.toSnapshot() ?? null;
        repo.setActivityReaction("entry-v3", "member_a", "🎉", 3500);
        const entry = repo.getActivityEntry("entry-v3");
        return {
          version: version.version,
          household,
          entry,
        };
      });
    });

    expect(result.version).toBe(LATEST_SCHEMA_VERSION);
    expect(result.household?.balance).toBe(88);
    expect(result.household?.pausedAt).toBe(2500);
    expect(result.household?.pinnedRewardId).toBeNull();
    expect(result.entry?.id).toBe("entry-v3");
    expect(result.entry?.reactions).toEqual([
      { memberSlot: "member_a", reaction: "🎉", updatedAt: 3500 },
    ]);
  });

  it("migrates a v4 database to v5 adding custom_themes without losing existing rows", async () => {
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("migrations-v4-upgrade"));
    const result = await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(`
        CREATE TABLE schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at INTEGER NOT NULL
        );
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (1, 1000), (2, 1500), (3, 2000), (4, 2500);
        CREATE TABLE household_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          assigner_slot TEXT NOT NULL,
          balance INTEGER NOT NULL,
          key_fingerprint TEXT NOT NULL,
          encrypted_profile TEXT NOT NULL,
          timezone TEXT NOT NULL,
          paused_at INTEGER,
          pinned_reward_id TEXT,
          version INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO household_state (
          id, assigner_slot, balance, key_fingerprint, encrypted_profile, timezone,
          paused_at, pinned_reward_id, version, updated_at
        ) VALUES (
          1, 'member_a', 120, '0123456789abcdef0123456789abcdef',
          '{"v":1,"iv":"aXY","ct":"Y3Q"}', 'UTC', NULL, 'reward-v4', 9, 4000
        );
        CREATE TABLE activity_reactions (
          entry_id TEXT NOT NULL,
          member_slot TEXT NOT NULL,
          reaction TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (entry_id, member_slot)
        );
        INSERT INTO activity_reactions (entry_id, member_slot, reaction, updated_at)
        VALUES ('entry-v4', 'member_b', '❤️', 3900);
      `);

      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      return uow.run((repo) => {
        const version = state.storage.sql
          .exec<SchemaVersionRow>(
            "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
          )
          .one();
        const household = repo.get()?.toSnapshot() ?? null;
        repo.saveCustomTheme({
          id: "theme-v5",
          encryptedPayload: { v: 1, iv: "aXY", ct: "Y3Q" },
          createdBy: "member_b",
          createdAt: 4500,
          updatedAt: 4500,
        });
        const themes = repo.listCustomThemes();
        const reactionCount = state.storage.sql
          .exec<{ count: number }>("SELECT COUNT(*) AS count FROM activity_reactions")
          .one().count;
        return {
          version: version.version,
          household,
          themes,
          reactionCount,
        };
      });
    });

    expect(result.version).toBe(LATEST_SCHEMA_VERSION);
    expect(result.household?.balance).toBe(120);
    expect(result.household?.pinnedRewardId).toBe("reward-v4");
    expect(result.reactionCount).toBe(1);
    expect(result.themes).toEqual([
      {
        id: "theme-v5",
        encryptedPayload: { v: 1, iv: "aXY", ct: "Y3Q" },
        createdBy: "member_b",
        createdAt: 4500,
        updatedAt: 4500,
      },
    ]);
  });

  it("migrates a complete v5 two-member database to v6 jar-primary with zero row loss and preserved keyFingerprint", async () => {
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("migrations-v5-upgrade"));
    const result = await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(`
        CREATE TABLE schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at INTEGER NOT NULL
        );
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (1, 1000), (2, 1500), (3, 2000), (4, 2500), (5, 3000);

        CREATE TABLE household_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          assigner_slot TEXT NOT NULL,
          balance INTEGER NOT NULL,
          key_fingerprint TEXT NOT NULL,
          encrypted_profile TEXT NOT NULL,
          timezone TEXT NOT NULL,
          paused_at INTEGER,
          pinned_reward_id TEXT,
          version INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO household_state (
          id, assigner_slot, balance, key_fingerprint, encrypted_profile, timezone,
          paused_at, pinned_reward_id, version, updated_at
        ) VALUES (
          1, 'member_b', 250, 'fedcba9876543210fedcba9876543210',
          '{"v":1,"iv":"aXY","ct":"Y3Q"}', 'America/New_York', 4100, 'reward-v5', 14, 5000
        );

        CREATE TABLE quests (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          points INTEGER NOT NULL CHECK (points > 0),
          requires_approval INTEGER NOT NULL DEFAULT 0,
          recurrence_type TEXT NOT NULL,
          recurrence_config TEXT NOT NULL,
          status TEXT NOT NULL,
          current_cycle_key TEXT NOT NULL,
          streak_count INTEGER NOT NULL DEFAULT 0,
          last_completed_cycle TEXT,
          pending_submission_id TEXT,
          pending_note_enc TEXT,
          last_rejection_note_enc TEXT,
          last_approval_note_enc TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO quests (
          id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
          status, current_cycle_key, streak_count, sort_order, created_at, updated_at
        ) VALUES (
          'quest-v5', '{"v":1,"iv":"aXY","ct":"Y3Q"}', 25, 1, 'daily', '{"type":"daily"}',
          'pending_approval', '2026-12-01', 3, 1, 3500, 4000
        );

        CREATE TABLE house_rules (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          default_bonus_points INTEGER,
          default_deduction_points INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO house_rules (
          id, encrypted_payload, default_bonus_points, default_deduction_points,
          sort_order, created_at, updated_at
        ) VALUES (
          'rule-v5', '{"v":1,"iv":"aXY","ct":"Y3Q"}', 10, 5, 1, 3500, 3500
        );

        CREATE TABLE makeups (
          id TEXT PRIMARY KEY,
          rule_id TEXT,
          encrypted_payload TEXT NOT NULL,
          points_restored INTEGER NOT NULL DEFAULT 0 CHECK (points_restored >= 0),
          status TEXT NOT NULL,
          pending_note_enc TEXT,
          last_feedback_note_enc TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO makeups (
          id, rule_id, encrypted_payload, points_restored, status, created_at, updated_at
        ) VALUES (
          'makeup-v5', 'rule-v5', '{"v":1,"iv":"aXY","ct":"Y3Q"}', 5, 'open', 3600, 3600
        );

        CREATE TABLE rewards (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          cost INTEGER NOT NULL CHECK (cost > 0),
          stock_remaining INTEGER,
          cooldown_hours INTEGER,
          last_redeemed_at INTEGER,
          active INTEGER NOT NULL DEFAULT 1,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO rewards (
          id, encrypted_payload, cost, stock_remaining, cooldown_hours, active,
          sort_order, created_at, updated_at
        ) VALUES (
          'reward-v5', '{"v":1,"iv":"aXY","ct":"Y3Q"}', 100, 2, 24, 1, 1, 3700, 3700
        );

        CREATE TABLE redemptions (
          id TEXT PRIMARY KEY,
          reward_id TEXT NOT NULL,
          encrypted_snapshot TEXT NOT NULL,
          cost INTEGER NOT NULL CHECK (cost > 0),
          status TEXT NOT NULL,
          redeemed_by TEXT NOT NULL,
          resolved_note_enc TEXT,
          created_at INTEGER NOT NULL,
          resolved_at INTEGER
        );
        INSERT INTO redemptions (
          id, reward_id, encrypted_snapshot, cost, status, redeemed_by, created_at
        ) VALUES (
          'redemption-v5', 'reward-v5', '{"v":1,"iv":"aXY","ct":"Y3Q"}', 100, 'pending', 'member_a', 3800
        );

        CREATE TABLE activity_entries (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT NOT NULL UNIQUE,
          entry_type TEXT NOT NULL,
          delta INTEGER NOT NULL,
          balance_after INTEGER NOT NULL,
          actor_slot TEXT NOT NULL,
          ref_id TEXT,
          encrypted_meta TEXT,
          created_at INTEGER NOT NULL
        );
        INSERT INTO activity_entries (
          id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at
        ) VALUES (
          'entry-v5', 'bonus_awarded', 50, 250, 'member_b', NULL, NULL, 3900
        );

        CREATE TABLE activity_reactions (
          entry_id TEXT NOT NULL,
          member_slot TEXT NOT NULL,
          reaction TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (entry_id, member_slot)
        );
        INSERT INTO activity_reactions (entry_id, member_slot, reaction, updated_at)
        VALUES ('entry-v5', 'member_a', '⭐', 3950);

        CREATE TABLE custom_themes (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO custom_themes (id, encrypted_payload, created_by, created_at, updated_at)
        VALUES ('theme-v5', '{"v":1,"iv":"aXY","ct":"Y3Q"}', 'member_a', 4000, 4000);
      `);

      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      return uow.runMultiJar((multiRepo) =>
        uow.run((repo) => {
          const version = state.storage.sql
            .exec<SchemaVersionRow>(
              "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
            )
            .one().version;
          const primaryJar = multiRepo.getJar("jar-primary");
          const jarMembers = multiRepo.listJarMembers("jar-primary");
          return {
            version,
            primaryJar,
            jarMembers,
            household: repo.get()?.toSnapshot() ?? null,
            quests: repo.listQuests(true).map((q) => q.toSnapshot()),
            rules: repo.listHouseRules().map((r) => r.toSnapshot()),
            hasMakeups:
              state.storage.sql
                .exec<NameRow>(
                  "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'makeups'",
                )
                .toArray().length === 1,
            rewards: repo.listRewards(true).map((r) => r.toSnapshot()),
            redemptions: repo.listRedemptions(20).map((r) => r.toSnapshot()),
            activity: repo.listActivity(20),
            themes: repo.listCustomThemes(),
          };
        }),
      );
    });

    expect(result.version).toBe(LATEST_SCHEMA_VERSION);
    expect(result.primaryJar).toMatchObject({
      id: "jar-primary",
      ownerMemberId: "member_b",
      earnerMemberId: "member_a",
      balance: 250,
      keyFingerprint: "fedcba9876543210fedcba9876543210",
      timezone: "America/New_York",
      status: "active",
      pausedAt: 4100,
      pinnedRewardId: "reward-v5",
      version: 14,
    });
    expect(result.jarMembers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ jarId: "jar-primary", memberId: "member_b", role: "owner" }),
        expect.objectContaining({ jarId: "jar-primary", memberId: "member_a", role: "earner" }),
      ]),
    );
    expect(result.household?.keyFingerprint).toBe("fedcba9876543210fedcba9876543210");
    expect(result.household?.assignerSlot).toBe("member_b");
    expect(result.quests.map((q) => q.id)).toEqual(["quest-v5"]);
    expect(result.rules.map((r) => r.id)).toEqual(["rule-v5"]);
    expect(result.hasMakeups).toBe(false);
    expect(result.rewards.map((r) => r.id)).toEqual(["reward-v5"]);
    expect(result.redemptions).toHaveLength(1);
    expect(result.redemptions[0]?.redeemedByMemberId).toBe("member_a");
    expect(result.activity).toHaveLength(1);
    expect(result.activity[0]?.actorMemberId).toBe("member_b");
    expect(result.activity[0]?.reactions).toEqual([
      { memberSlot: "member_a", reaction: "⭐", updatedAt: 3950 },
    ]);
    expect(result.themes.map((t) => t.id)).toEqual(["theme-v5"]);
  });

  it("migrates a v6 database to v7 backfilling push_subscriptions.member_id and defaulting muted_jar_ids to []", async () => {
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("migrations-v6-upgrade"));
    const result = await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(`
        CREATE TABLE schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at INTEGER NOT NULL
        );
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (1, 1000), (2, 1500), (3, 2000), (4, 2500), (5, 3000), (6, 3500);

        CREATE TABLE push_subscriptions (
          id TEXT PRIMARY KEY,
          member_slot TEXT NOT NULL,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          enabled_events TEXT NOT NULL,
          quiet_start_minutes INTEGER,
          quiet_end_minutes INTEGER,
          timezone TEXT,
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL
        );
        INSERT INTO push_subscriptions (
          id, member_slot, endpoint, p256dh, auth, enabled_events,
          quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
        ) VALUES (
          'sub-v6', 'member_b', 'https://push.example.com/v6', 'p256dh-v6', 'auth-v6',
          '["quest_approved","points_adjusted"]', 1320, 420, 'UTC', 3100, 3400
        );
      `);

      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      return uow.run((repo) => {
        const version = state.storage.sql
          .exec<SchemaVersionRow>(
            "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
          )
          .one().version;
        const subscriptions = repo.listPushSubscriptions("member_b");
        return { version, subscriptions };
      });
    });

    expect(result.version).toBe(LATEST_SCHEMA_VERSION);
    expect(result.subscriptions).toEqual([
      {
        id: "sub-v6",
        memberSlot: "member_b",
        memberId: "member_b",
        endpoint: "https://push.example.com/v6",
        p256dh: "p256dh-v6",
        auth: "auth-v6",
        enabledEvents: ["quest_approved", "points_adjusted"],
        mutedJarIds: [],
        quietStartMinutes: 1320,
        quietEndMinutes: 420,
        timezone: "UTC",
        createdAt: 3100,
        lastSeenAt: 3400,
      },
    ]);
  });

  it("migrates a v7 database to v8 adding jars.assigner_slot and composite jar-scoped primary keys without losing rows", async () => {
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("migration-v7-to-v8"));

    const result = await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(`
        CREATE TABLE schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at INTEGER NOT NULL
        );
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (1, 1000), (2, 1500), (3, 2000), (4, 2500), (5, 3000), (6, 3500), (7, 4000);

        CREATE TABLE jars (
          id TEXT PRIMARY KEY,
          owner_member_id TEXT NOT NULL,
          earner_member_id TEXT NOT NULL,
          balance INTEGER NOT NULL DEFAULT 0,
          key_fingerprint TEXT NOT NULL,
          encrypted_profile TEXT NOT NULL,
          timezone TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          paused_at INTEGER,
          pinned_reward_id TEXT,
          version INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO jars (
          id, owner_member_id, earner_member_id, balance, key_fingerprint, encrypted_profile,
          timezone, status, paused_at, pinned_reward_id, version, created_at, updated_at
        ) VALUES (
          'jar-primary', 'member_b', 'member_a', 15, '0123456789abcdef0123456789abcdef',
          '{"v":1,"iv":"aXZfMTIzNDU2","ct":"Y3RfcHJvZmlsZQ"}',
          'UTC', 'active', NULL, NULL, 3, 1000, 4000
        ), (
          'jar-second', 'member_c', 'member_d', 5, 'abcdef0123456789abcdef0123456789',
          '{"v":1,"iv":"aXZfMTIzNDU2","ct":"Y3RfcHJvZmlsZQ"}',
          'UTC', 'active', NULL, NULL, 1, 2000, 4000
        );

        CREATE TABLE quests (
          id TEXT PRIMARY KEY,
          jar_id TEXT NOT NULL DEFAULT 'jar-primary',
          encrypted_payload TEXT NOT NULL,
          points INTEGER NOT NULL CHECK (points > 0),
          requires_approval INTEGER NOT NULL DEFAULT 0,
          recurrence_type TEXT NOT NULL,
          recurrence_config TEXT NOT NULL,
          status TEXT NOT NULL,
          current_cycle_key TEXT NOT NULL,
          streak_count INTEGER NOT NULL DEFAULT 0,
          last_completed_cycle TEXT,
          pending_submission_id TEXT,
          pending_note_enc TEXT,
          last_rejection_note_enc TEXT,
          last_approval_note_enc TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO quests (
          id, jar_id, encrypted_payload, points, requires_approval, recurrence_type,
          recurrence_config, status, current_cycle_key, streak_count, sort_order, created_at, updated_at
        ) VALUES (
          'q-same', 'jar-primary', '{"v":1,"iv":"aXZfMTIzNDU2","ct":"Y3RfcXVlc3Q"}',
          10, 0, 'daily', '{}', 'open', '2026-12-01', 2, 1, 1000, 4000
        );
      `);

      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      return uow.runMultiJar((repo) => {
        const version = state.storage.sql
          .exec<SchemaVersionRow>(
            "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
          )
          .one().version;
        const primaryJar = repo.getJar("jar-primary");
        const secondJar = repo.getJar("jar-second");

        // Verify composite PK allows inserting the same quest id into jar-second
        state.storage.sql.exec(
          `INSERT INTO quests (
             id, jar_id, encrypted_payload, points, requires_approval, recurrence_type,
             recurrence_config, status, current_cycle_key, streak_count, sort_order, created_at, updated_at
           ) VALUES (
             'q-same', 'jar-second', '{"v":1,"iv":"aXZfMTIzNDU2","ct":"Y3RfcXVlc3Qy"}',
             20, 0, 'daily', '{}', 'open', '2026-12-01', 0, 1, 2000, 4000
           )`,
        );
        const questCount = state.storage.sql
          .exec<{ count: number }>("SELECT COUNT(*) AS count FROM quests WHERE id = 'q-same'")
          .one().count;
        return {
          version,
          primaryAssignerSlot: primaryJar?.assignerSlot ?? null,
          secondAssignerSlot: secondJar?.assignerSlot ?? null,
          questCount,
        };
      });
    });

    expect(result.version).toBe(LATEST_SCHEMA_VERSION);
    expect(result.primaryAssignerSlot).toBe("member_b");
    expect(result.secondAssignerSlot).toBe("member_a");
    expect(result.questCount).toBe(2);
  });
});
