import { DurableObject } from "cloudflare:workers";
import { normalizeTimeZone } from "@narrowleaf/domain/time-zone";
import { applyMigrations } from "./migrations.ts";
import { ownerStoreMigrations } from "./owner-store-migrations.ts";

export type NewPasskey = {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  aaguid: string;
  name: string;
  lastUsedAt: number | null;
};

type NewOwner = { userId: string; displayName: string; timeZone: string };

// One person's data (documentation/decisions/0004-durable-object-per-person.md).
export class OwnerStore extends DurableObject<unknown> {
  constructor(state: DurableObjectState, environment: unknown) {
    super(state, environment);
    void state.blockConcurrencyWhile(() => {
      applyMigrations(state.storage, ownerStoreMigrations, {
        className: "OwnerStore",
      });
      return Promise.resolve();
    });
  }

  initializeOwner(owner: NewOwner, passkey?: NewPasskey): void {
    const storage = this.ctx.storage;
    storage.transactionSync(() => {
      const existing = storage.sql
        .exec("SELECT 1 FROM profile WHERE id = 1")
        .toArray();
      if (existing.length > 0) return;
      const now = Date.now();
      storage.sql.exec(
        "INSERT INTO profile (id, user_id, display_name, time_zone, created_at) VALUES (1, ?, ?, ?, ?)",
        owner.userId,
        owner.displayName,
        normalizeTimeZone(owner.timeZone),
        now,
      );
      if (passkey) this.insertPasskey(passkey, now);
      this.bumpVersion();
    });
  }

  getProfile(): {
    userId: string;
    displayName: string;
    timeZone: string;
  } | null {
    const row = this.ctx.storage.sql
      .exec<{ user_id: string; display_name: string; time_zone: string }>(
        "SELECT user_id, display_name, time_zone FROM profile WHERE id = 1",
      )
      .toArray()[0];
    if (!row) return null;
    return {
      userId: row.user_id,
      displayName: row.display_name,
      timeZone: row.time_zone,
    };
  }

  getVersion(): number {
    return this.ctx.storage.sql
      .exec<{ version: number }>("SELECT version FROM metadata WHERE id = 1")
      .one().version;
  }

  private insertPasskey(passkey: NewPasskey, now: number): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO passkeys
        (credential_id, public_key, counter, transports, aaguid, name, created_at, last_used_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      passkey.credentialId,
      passkey.publicKey.slice().buffer,
      passkey.counter,
      JSON.stringify(passkey.transports),
      passkey.aaguid,
      passkey.name,
      now,
      passkey.lastUsedAt,
    );
  }

  // Every write method calls this once, inside its own transactionSync
  // (documentation/decisions/0018-change-versions-before-sync.md).
  private bumpVersion(): void {
    this.ctx.storage.sql.exec(
      "UPDATE metadata SET version = version + 1 WHERE id = 1",
    );
  }
}
