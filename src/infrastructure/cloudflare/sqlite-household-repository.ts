import * as v from "valibot";
import type {
  HouseholdRepository,
  HouseholdUnitOfWork,
  StoredIdempotencyRecord,
} from "../../application/household/household-repository";
import {
  parseActivityType,
  type ActivityEntry,
  type NewActivityEntry,
} from "../../domain/activity/activity-entry";
import { Household } from "../../domain/household/household";
import { parsePartnerSlot, type PartnerSlot } from "../../domain/household/partner-slot";

const storedEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.pipe(v.string(), v.minLength(1)),
  ct: v.pipe(v.string(), v.minLength(1)),
});

interface HouseholdStateRow extends Record<string, SqlStorageValue> {
  assigner_slot: string;
  balance: number;
  key_fingerprint: string;
  encrypted_profile: string;
  timezone: string;
  version: number;
  updated_at: number;
}

interface ActivityEntryRow extends Record<string, SqlStorageValue> {
  seq: number;
  id: string;
  entry_type: string;
  delta: number;
  balance_after: number;
  actor_slot: string;
  ref_id: string | null;
  encrypted_meta: string | null;
  created_at: number;
}

interface IdempotencyRow extends Record<string, SqlStorageValue> {
  status_code: number;
  response_json: string;
}

function mapActivityRow(row: ActivityEntryRow): ActivityEntry {
  const entryType = parseActivityType(row.entry_type);
  if (entryType === null) {
    throw new Error(`Corrupted entry_type in activity_entries: ${row.entry_type}`);
  }
  const actorSlot = parsePartnerSlot(row.actor_slot);
  if (actorSlot === null) {
    throw new Error(`Corrupted actor_slot in activity_entries: ${row.actor_slot}`);
  }
  const encryptedMeta =
    row.encrypted_meta === null
      ? null
      : v.parse(storedEnvelopeSchema, JSON.parse(row.encrypted_meta));

  return {
    seq: row.seq,
    id: row.id,
    entryType,
    delta: row.delta,
    balanceAfter: row.balance_after,
    actorSlot,
    refId: row.ref_id,
    encryptedMeta,
    createdAt: row.created_at,
  };
}

export class SqliteHouseholdUnitOfWork implements HouseholdUnitOfWork {
  readonly #storage: DurableObjectStorage;
  #schemaReady = false;

  public constructor(storage: DurableObjectStorage) {
    this.#storage = storage;
  }

  public ensureSchema(): void {
    if (this.#schemaReady) {
      return;
    }
    this.#storage.sql.exec(`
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
        partner_slot TEXT NOT NULL,
        status_code INTEGER NOT NULL,
        response_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    this.#schemaReady = true;
  }

  public run<T>(work: (repository: HouseholdRepository) => T): T {
    this.ensureSchema();
    const sql = this.#storage.sql;
    const repository: HouseholdRepository = {
      get(): Household | null {
        const rows = sql
          .exec<HouseholdStateRow>(
            `SELECT assigner_slot, balance, key_fingerprint, encrypted_profile, timezone, version, updated_at
             FROM household_state
             WHERE id = 1`,
          )
          .toArray();
        const row = rows[0];
        if (row === undefined) {
          return null;
        }
        const assignerSlot = parsePartnerSlot(row.assigner_slot);
        if (assignerSlot === null) {
          throw new Error("Corrupted assigner_slot in household_state.");
        }
        const encryptedProfile = v.parse(storedEnvelopeSchema, JSON.parse(row.encrypted_profile));
        return Household.rehydrate({
          assignerSlot,
          balance: row.balance,
          keyFingerprint: row.key_fingerprint,
          encryptedProfile,
          timezone: row.timezone,
          version: row.version,
          updatedAt: row.updated_at,
        });
      },

      save(household: Household): void {
        const snapshot = household.toSnapshot();
        sql.exec(
          `INSERT INTO household_state (
             id, assigner_slot, balance, key_fingerprint, encrypted_profile, timezone, version, updated_at
           ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             assigner_slot = excluded.assigner_slot,
             balance = excluded.balance,
             key_fingerprint = excluded.key_fingerprint,
             encrypted_profile = excluded.encrypted_profile,
             timezone = excluded.timezone,
             version = excluded.version,
             updated_at = excluded.updated_at`,
          snapshot.assignerSlot,
          snapshot.balance,
          snapshot.keyFingerprint,
          JSON.stringify(snapshot.encryptedProfile),
          snapshot.timezone,
          snapshot.version,
          snapshot.updatedAt,
        );
      },

      appendActivity(entry: NewActivityEntry): ActivityEntry {
        const rows = sql
          .exec<ActivityEntryRow>(
            `INSERT INTO activity_entries (
               id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             RETURNING seq, id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at`,
            entry.id,
            entry.entryType,
            entry.delta,
            entry.balanceAfter,
            entry.actorSlot,
            entry.refId,
            entry.encryptedMeta === null ? null : JSON.stringify(entry.encryptedMeta),
            entry.createdAt,
          )
          .toArray();
        const inserted = rows[0];
        if (inserted === undefined) {
          throw new Error("Failed to insert activity entry.");
        }
        return mapActivityRow(inserted);
      },

      listActivity(limit: number, beforeSeq?: number): readonly ActivityEntry[] {
        const rows =
          beforeSeq !== undefined
            ? sql
                .exec<ActivityEntryRow>(
                  `SELECT seq, id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at
                   FROM activity_entries
                   WHERE seq < ?
                   ORDER BY seq DESC
                   LIMIT ?`,
                  beforeSeq,
                  limit,
                )
                .toArray()
            : sql
                .exec<ActivityEntryRow>(
                  `SELECT seq, id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at
                   FROM activity_entries
                   ORDER BY seq DESC
                   LIMIT ?`,
                  limit,
                )
                .toArray();
        return rows.map(mapActivityRow);
      },

      getIdempotentResult(key: string, actor: PartnerSlot): StoredIdempotencyRecord | null {
        const rows = sql
          .exec<IdempotencyRow>(
            `SELECT status_code, response_json
             FROM idempotency_keys
             WHERE key = ? AND partner_slot = ?`,
            key,
            actor,
          )
          .toArray();
        const row = rows[0];
        if (row === undefined) {
          return null;
        }
        return { statusCode: row.status_code, responseJson: row.response_json };
      },

      saveIdempotentResult(
        key: string,
        actor: PartnerSlot,
        statusCode: number,
        responseJson: string,
        nowMs: number,
      ): void {
        sql.exec(
          `INSERT OR IGNORE INTO idempotency_keys (key, partner_slot, status_code, response_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          key,
          actor,
          statusCode,
          responseJson,
          nowMs,
        );
      },

      pruneIdempotencyKeys(olderThanMs: number): void {
        sql.exec(`DELETE FROM idempotency_keys WHERE created_at < ?`, olderThanMs);
      },
    };

    return this.#storage.transactionSync(() => work(repository));
  }
}
