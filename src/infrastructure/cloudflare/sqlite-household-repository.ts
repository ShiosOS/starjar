import * as v from "valibot";
import type {
  HouseholdRepository,
  HouseholdUnitOfWork,
} from "../../application/household/household-repository";
import { Household } from "../../domain/household/household";
import { parsePartnerSlot } from "../../domain/household/partner-slot";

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
      )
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
    };

    return this.#storage.transactionSync(() => work(repository));
  }
}
