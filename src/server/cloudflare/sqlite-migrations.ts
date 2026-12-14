import { otherMemberSlot, parseMemberSlot } from "../../shared/domain/household/member-slot";
import { PRIMARY_JAR_ID } from "../../shared/domain/jars/jar";

interface HouseholdStateRow extends Record<string, SqlStorageValue> {
  assigner_slot: string;
  balance: number;
  key_fingerprint: string;
  encrypted_profile: string;
  timezone: string;
  paused_at: number | null;
  pinned_reward_id: string | null;
  version: number;
  updated_at: number;
}

interface SchemaVersionRow extends Record<string, SqlStorageValue> {
  version: number;
}

interface TableSqlRow extends Record<string, SqlStorageValue> {
  sql: string | null;
}

interface SqliteMigration {
  readonly version: number;
  readonly up: (sql: SqlStorage) => void;
}

function getTableCreateSql(sql: SqlStorage, tableName: string): string {
  const row = sql
    .exec<TableSqlRow>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", tableName)
    .toArray()[0];
  return row?.sql ?? "";
}

function addColumnIfMissing(
  sql: SqlStorage,
  tableName: string,
  columnName: string,
  columnDefinition: string,
): boolean {
  const createSql = getTableCreateSql(sql, tableName);
  if (createSql.length === 0) {
    return false;
  }
  if (!createSql.includes(columnName)) {
    sql.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition}`);
  }
  return true;
}

export const JAR_PARTITIONED_TABLES = [
  "quests",
  "house_rules",
  "rewards",
  "redemptions",
  "activity_entries",
  "custom_themes",
] as const;

const MIGRATIONS: readonly SqliteMigration[] = [
  {
    version: 1,
    up(sql: SqlStorage): void {
      sql.exec(`
        CREATE TABLE IF NOT EXISTS household_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          assigner_slot TEXT NOT NULL,
          balance INTEGER NOT NULL,
          key_fingerprint TEXT NOT NULL,
          encrypted_profile TEXT NOT NULL,
          timezone TEXT NOT NULL,
          version INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS quests (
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

        CREATE TABLE IF NOT EXISTS rewards (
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

        CREATE TABLE IF NOT EXISTS redemptions (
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

        CREATE TABLE IF NOT EXISTS activity_entries (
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

        CREATE TABLE IF NOT EXISTS idempotency_keys (
          key TEXT PRIMARY KEY,
          member_slot TEXT NOT NULL,
          status_code INTEGER NOT NULL,
          response_json TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          member_slot TEXT NOT NULL,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          enabled_events TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 2,
    up(sql: SqlStorage): void {
      addColumnIfMissing(sql, "quests", "last_approval_note_enc", "TEXT");

      sql.exec(`
        CREATE TABLE IF NOT EXISTS house_rules (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          default_bonus_points INTEGER,
          default_deduction_points INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS makeups (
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
      `);
    },
  },
  {
    version: 3,
    up(sql: SqlStorage): void {
      addColumnIfMissing(sql, "household_state", "paused_at", "INTEGER");
      addColumnIfMissing(sql, "push_subscriptions", "quiet_start_minutes", "INTEGER");
      addColumnIfMissing(sql, "push_subscriptions", "quiet_end_minutes", "INTEGER");
      addColumnIfMissing(sql, "push_subscriptions", "timezone", "TEXT");
    },
  },
  {
    version: 4,
    up(sql: SqlStorage): void {
      addColumnIfMissing(sql, "household_state", "pinned_reward_id", "TEXT");

      sql.exec(`
        CREATE TABLE IF NOT EXISTS activity_reactions (
          entry_id TEXT NOT NULL,
          member_slot TEXT NOT NULL,
          reaction TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (entry_id, member_slot)
        );
      `);
    },
  },
  {
    version: 5,
    up(sql: SqlStorage): void {
      sql.exec(`
        CREATE TABLE IF NOT EXISTS custom_themes (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 6,
    up(sql: SqlStorage): void {
      sql.exec(`
        CREATE TABLE IF NOT EXISTS members (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          is_admin INTEGER NOT NULL DEFAULT 0,
          can_create_jars INTEGER NOT NULL DEFAULT 0,
          invited_by TEXT,
          created_at INTEGER NOT NULL,
          revoked_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS jars (
          id TEXT PRIMARY KEY,
          owner_member_id TEXT NOT NULL,
          earner_member_id TEXT NOT NULL,
          balance INTEGER NOT NULL DEFAULT 0,
          key_fingerprint TEXT NOT NULL,
          encrypted_profile TEXT NOT NULL,
          timezone TEXT NOT NULL DEFAULT 'UTC',
          status TEXT NOT NULL DEFAULT 'active',
          paused_at INTEGER,
          pinned_reward_id TEXT,
          version INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS jar_members (
          jar_id TEXT NOT NULL,
          member_id TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('owner', 'organizer', 'earner')),
          created_at INTEGER NOT NULL,
          PRIMARY KEY (jar_id, member_id)
        );

        CREATE INDEX IF NOT EXISTS idx_jar_members_member_id ON jar_members(member_id);
      `);

      const v6Tables = [...JAR_PARTITIONED_TABLES, "makeups"];
      for (const table of v6Tables) {
        if (addColumnIfMissing(sql, table, "jar_id", `TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}'`)) {
          sql.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_jar_id ON ${table}(jar_id)`);
        }
      }

      if (addColumnIfMissing(sql, "activity_entries", "actor_member_id", "TEXT")) {
        sql.exec(
          "UPDATE activity_entries SET actor_member_id = actor_slot WHERE actor_member_id IS NULL",
        );
      }

      if (addColumnIfMissing(sql, "redemptions", "redeemed_by_member_id", "TEXT")) {
        sql.exec(
          "UPDATE redemptions SET redeemed_by_member_id = redeemed_by WHERE redeemed_by_member_id IS NULL",
        );
      }

      if (addColumnIfMissing(sql, "custom_themes", "created_by_member_id", "TEXT")) {
        sql.exec(
          "UPDATE custom_themes SET created_by_member_id = created_by WHERE created_by_member_id IS NULL",
        );
      }

      const reactionsSql = getTableCreateSql(sql, "activity_reactions");
      if (reactionsSql.length > 0 && !reactionsSql.includes("member_id")) {
        sql.exec(`
          CREATE TABLE activity_reactions_v6 (
            entry_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            member_slot TEXT NOT NULL,
            reaction TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (entry_id, member_id)
          );
          INSERT INTO activity_reactions_v6 (entry_id, member_id, member_slot, reaction, updated_at)
          SELECT entry_id, member_slot, member_slot, reaction, updated_at FROM activity_reactions;
          DROP TABLE activity_reactions;
          ALTER TABLE activity_reactions_v6 RENAME TO activity_reactions;
        `);
      }

      if (getTableCreateSql(sql, "household_state").length > 0) {
        const legacyRows = sql
          .exec<HouseholdStateRow>(
            `SELECT assigner_slot, balance, key_fingerprint, encrypted_profile, timezone,
                    paused_at, pinned_reward_id, version, updated_at
             FROM household_state
             WHERE id = 1`,
          )
          .toArray();
        const legacy = legacyRows[0];
        const existingPrimary = sql
          .exec<{ id: string }>("SELECT id FROM jars WHERE id = ?", PRIMARY_JAR_ID)
          .toArray();
        if (legacy !== undefined && existingPrimary.length === 0) {
          const ownerSlot = parseMemberSlot(legacy.assigner_slot) ?? "member_a";
          const earnerSlot = otherMemberSlot(ownerSlot);
          sql.exec(
            `INSERT INTO jars (
               id, owner_member_id, earner_member_id, balance, key_fingerprint, encrypted_profile,
               timezone, status, paused_at, pinned_reward_id, version, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
            PRIMARY_JAR_ID,
            ownerSlot,
            earnerSlot,
            legacy.balance,
            legacy.key_fingerprint,
            legacy.encrypted_profile,
            legacy.timezone,
            legacy.paused_at,
            legacy.pinned_reward_id,
            legacy.version,
            legacy.updated_at,
            legacy.updated_at,
          );
          sql.exec(
            `INSERT OR IGNORE INTO jar_members (jar_id, member_id, role, created_at)
             VALUES (?, ?, 'owner', ?), (?, ?, 'earner', ?)`,
            PRIMARY_JAR_ID,
            ownerSlot,
            legacy.updated_at,
            PRIMARY_JAR_ID,
            earnerSlot,
            legacy.updated_at,
          );
        }
      }
    },
  },
  {
    version: 7,
    up(sql: SqlStorage): void {
      if (addColumnIfMissing(sql, "push_subscriptions", "member_id", "TEXT")) {
        sql.exec("UPDATE push_subscriptions SET member_id = member_slot WHERE member_id IS NULL");
        sql.exec(
          "CREATE INDEX IF NOT EXISTS idx_push_subscriptions_member_id ON push_subscriptions(member_id)",
        );
      }
      addColumnIfMissing(sql, "push_subscriptions", "muted_jar_ids", "TEXT NOT NULL DEFAULT '[]'");
    },
  },
  {
    version: 8,
    up(sql: SqlStorage): void {
      const hasTable = (tableName: string): boolean => getTableCreateSql(sql, tableName).length > 0;

      if (addColumnIfMissing(sql, "jars", "assigner_slot", "TEXT NOT NULL DEFAULT 'member_a'")) {
        sql.exec(
          `UPDATE jars
           SET assigner_slot = CASE
             WHEN owner_member_id = 'member_b' THEN 'member_b'
             ELSE 'member_a'
           END`,
        );
      }

      if (hasTable("quests")) {
        sql.exec(`
          CREATE TABLE quests_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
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
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO quests_v8 (
            id, jar_id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
            status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
            pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
          )
          SELECT id, jar_id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
                 status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
                 pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
          FROM quests;
          DROP TABLE quests;
          ALTER TABLE quests_v8 RENAME TO quests;
          CREATE INDEX IF NOT EXISTS idx_quests_jar_id ON quests(jar_id);
        `);
      }

      if (hasTable("house_rules")) {
        sql.exec(`
          CREATE TABLE house_rules_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            encrypted_payload TEXT NOT NULL,
            default_bonus_points INTEGER,
            default_deduction_points INTEGER,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO house_rules_v8 (
            id, jar_id, encrypted_payload, default_bonus_points, default_deduction_points,
            sort_order, created_at, updated_at
          )
          SELECT id, jar_id, encrypted_payload, default_bonus_points, default_deduction_points,
                 sort_order, created_at, updated_at
          FROM house_rules;
          DROP TABLE house_rules;
          ALTER TABLE house_rules_v8 RENAME TO house_rules;
          CREATE INDEX IF NOT EXISTS idx_house_rules_jar_id ON house_rules(jar_id);
        `);
      }

      if (hasTable("makeups")) {
        sql.exec(`
          CREATE TABLE makeups_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            rule_id TEXT,
            encrypted_payload TEXT NOT NULL,
            points_restored INTEGER NOT NULL DEFAULT 0 CHECK (points_restored >= 0),
            status TEXT NOT NULL,
            pending_note_enc TEXT,
            last_feedback_note_enc TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO makeups_v8 (
            id, jar_id, rule_id, encrypted_payload, points_restored, status,
            pending_note_enc, last_feedback_note_enc, created_at, updated_at
          )
          SELECT id, jar_id, rule_id, encrypted_payload, points_restored, status,
                 pending_note_enc, last_feedback_note_enc, created_at, updated_at
          FROM makeups;
          DROP TABLE makeups;
          ALTER TABLE makeups_v8 RENAME TO makeups;
          CREATE INDEX IF NOT EXISTS idx_makeups_jar_id ON makeups(jar_id);
        `);
      }

      if (hasTable("rewards")) {
        sql.exec(`
          CREATE TABLE rewards_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            encrypted_payload TEXT NOT NULL,
            cost INTEGER NOT NULL CHECK (cost > 0),
            stock_remaining INTEGER,
            cooldown_hours INTEGER,
            last_redeemed_at INTEGER,
            active INTEGER NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO rewards_v8 (
            id, jar_id, encrypted_payload, cost, stock_remaining, cooldown_hours,
            last_redeemed_at, active, sort_order, created_at, updated_at
          )
          SELECT id, jar_id, encrypted_payload, cost, stock_remaining, cooldown_hours,
                 last_redeemed_at, active, sort_order, created_at, updated_at
          FROM rewards;
          DROP TABLE rewards;
          ALTER TABLE rewards_v8 RENAME TO rewards;
          CREATE INDEX IF NOT EXISTS idx_rewards_jar_id ON rewards(jar_id);
        `);
      }

      if (hasTable("redemptions")) {
        sql.exec(`
          CREATE TABLE redemptions_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            reward_id TEXT NOT NULL,
            encrypted_snapshot TEXT NOT NULL,
            cost INTEGER NOT NULL CHECK (cost > 0),
            status TEXT NOT NULL,
            redeemed_by TEXT NOT NULL,
            redeemed_by_member_id TEXT,
            resolved_note_enc TEXT,
            created_at INTEGER NOT NULL,
            resolved_at INTEGER,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO redemptions_v8 (
            id, jar_id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
            redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
          )
          SELECT id, jar_id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
                 redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
          FROM redemptions;
          DROP TABLE redemptions;
          ALTER TABLE redemptions_v8 RENAME TO redemptions;
          CREATE INDEX IF NOT EXISTS idx_redemptions_jar_id ON redemptions(jar_id);
        `);
      }

      if (hasTable("custom_themes")) {
        sql.exec(`
          CREATE TABLE custom_themes_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            encrypted_payload TEXT NOT NULL,
            created_by TEXT NOT NULL,
            created_by_member_id TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO custom_themes_v8 (
            id, jar_id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
          )
          SELECT id, jar_id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
          FROM custom_themes;
          DROP TABLE custom_themes;
          ALTER TABLE custom_themes_v8 RENAME TO custom_themes;
          CREATE INDEX IF NOT EXISTS idx_custom_themes_jar_id ON custom_themes(jar_id);
        `);
      }

      if (hasTable("activity_entries")) {
        sql.exec(`
          CREATE TABLE activity_entries_v8 (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            entry_type TEXT NOT NULL,
            delta INTEGER NOT NULL,
            balance_after INTEGER NOT NULL,
            actor_slot TEXT NOT NULL,
            actor_member_id TEXT,
            ref_id TEXT,
            encrypted_meta TEXT,
            created_at INTEGER NOT NULL,
            UNIQUE (jar_id, id)
          );
          INSERT INTO activity_entries_v8 (
            seq, id, jar_id, entry_type, delta, balance_after, actor_slot,
            actor_member_id, ref_id, encrypted_meta, created_at
          )
          SELECT seq, id, jar_id, entry_type, delta, balance_after, actor_slot,
                 actor_member_id, ref_id, encrypted_meta, created_at
          FROM activity_entries;
          DROP TABLE activity_entries;
          ALTER TABLE activity_entries_v8 RENAME TO activity_entries;
          CREATE INDEX IF NOT EXISTS idx_activity_entries_jar_id ON activity_entries(jar_id);
        `);
      }

      if (hasTable("activity_reactions")) {
        const jarIdExpr = hasTable("activity_entries")
          ? `COALESCE(
               (SELECT ae.jar_id FROM activity_entries ae WHERE ae.id = ar.entry_id LIMIT 1),
               '${PRIMARY_JAR_ID}'
             )`
          : `'${PRIMARY_JAR_ID}'`;
        sql.exec(`
          CREATE TABLE activity_reactions_v8 (
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            entry_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            member_slot TEXT NOT NULL,
            reaction TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, entry_id, member_id)
          );
          INSERT OR IGNORE INTO activity_reactions_v8 (
            jar_id, entry_id, member_id, member_slot, reaction, updated_at
          )
          SELECT ${jarIdExpr},
                 ar.entry_id, ar.member_id, ar.member_slot, ar.reaction, ar.updated_at
          FROM activity_reactions ar;
          DROP TABLE activity_reactions;
          ALTER TABLE activity_reactions_v8 RENAME TO activity_reactions;
        `);
      }

      if (hasTable("idempotency_keys")) {
        const hasJars = hasTable("jars");
        const jarIdExpr = hasJars
          ? `CASE
               WHEN instr(key, ':') > 0 AND EXISTS (SELECT 1 FROM jars WHERE id = substr(key, 1, instr(key, ':') - 1))
                 THEN substr(key, 1, instr(key, ':') - 1)
               ELSE '${PRIMARY_JAR_ID}'
             END`
          : `'${PRIMARY_JAR_ID}'`;
        const keyExpr = hasJars
          ? `CASE
               WHEN instr(key, ':') > 0 AND EXISTS (SELECT 1 FROM jars WHERE id = substr(key, 1, instr(key, ':') - 1))
                 THEN substr(key, instr(key, ':') + 1)
               ELSE key
             END`
          : "key";
        sql.exec(`
          CREATE TABLE idempotency_keys_v8 (
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            member_slot TEXT NOT NULL,
            key TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            response_json TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, member_slot, key)
          );
          INSERT OR IGNORE INTO idempotency_keys_v8 (
            jar_id, member_slot, key, status_code, response_json, created_at
          )
          SELECT ${jarIdExpr},
                 member_slot,
                 ${keyExpr},
                 status_code,
                 response_json,
                 created_at
          FROM idempotency_keys;
          DROP TABLE idempotency_keys;
          ALTER TABLE idempotency_keys_v8 RENAME TO idempotency_keys;
          CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created_at ON idempotency_keys(created_at);
        `);
      }
    },
  },
  {
    version: 9,
    up(sql): void {
      sql.exec("DROP TABLE IF EXISTS makeups;");
    },
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;

export function ensureMigratedSchema(sql: SqlStorage, runInTx: (fn: () => void) => void): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const versionRow = sql
    .exec<SchemaVersionRow>("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations")
    .one();
  let currentVersion = versionRow.version;

  for (const migration of MIGRATIONS) {
    if (migration.version > currentVersion) {
      runInTx(() => {
        migration.up(sql);
        sql.exec(
          "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
          migration.version,
          Date.now(),
        );
      });
      currentVersion = migration.version;
    }
  }
}
