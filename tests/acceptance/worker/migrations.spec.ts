import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  LATEST_SCHEMA_VERSION,
  SqliteHouseholdUnitOfWork,
} from "../../../src/server/cloudflare/sqlite-household-repository";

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
    expect(result.appliedCount).toEqual([1, 2, 3, 4, 5]);
    expect(result.tables).toEqual(
      expect.arrayContaining([
        "activity_entries",
        "activity_reactions",
        "custom_themes",
        "house_rules",
        "household_state",
        "idempotency_keys",
        "makeups",
        "push_subscriptions",
        "quests",
        "redemptions",
        "rewards",
        "schema_migrations",
      ]),
    );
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
    expect(result.hasMakeups).toBe(true);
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
});
