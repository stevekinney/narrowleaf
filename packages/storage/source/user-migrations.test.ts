import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyMigrations } from "./migrations.ts";
import { userMigrations } from "./user-migrations.ts";

const options = { className: "MigrationProbe" };
const firstUpgrade = userMigrations.slice(0, 1);
const dataTables = [
  "metadata",
  "profile",
  "passkeys",
  "sessions",
  "tasks",
  "write_limit",
] as const;

function freshProbe() {
  return environment.MIGRATION_PROBE.getByName(crypto.randomUUID());
}

function rows(storage: DurableObjectStorage, table: string): unknown[] {
  return storage.sql.exec(`SELECT * FROM ${table} ORDER BY rowid`).toArray();
}

function snapshot(storage: DurableObjectStorage): Record<string, unknown[]> {
  return Object.fromEntries(
    dataTables.map((table) => [table, rows(storage, table)]),
  );
}

function schema(storage: DurableObjectStorage): unknown[] {
  return storage.sql
    .exec(
      `SELECT type, name, tbl_name, sql FROM sqlite_master
       WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'
       ORDER BY name`,
    )
    .toArray();
}

function schemaVersion(storage: DurableObjectStorage): number {
  return storage.sql
    .exec<{ version: number }>(
      "SELECT version FROM schema_version WHERE id = 1",
    )
    .one().version;
}

/** One Inbox row and two Done rows, as production holds them before the upgrade. */
function seedPopulatedVersionOne(storage: DurableObjectStorage): void {
  applyMigrations(storage, firstUpgrade, options);
  storage.sql.exec("UPDATE metadata SET version = 7 WHERE id = 1");
  storage.sql.exec(
    "INSERT INTO profile (id, user_id, display_name, time_zone, created_at) VALUES (1, 'user-1', 'Alex', 'America/Denver', 1000)",
  );
  storage.sql.exec(
    "INSERT INTO passkeys (credential_id, public_key, counter, transports, aaguid, name, created_at, last_used_at) VALUES ('credential-1', x'0102', 3, '[]', 'aaguid', 'Laptop', 1000, 2000)",
  );
  storage.sql.exec(
    "INSERT INTO sessions (id, secret_hash, created_at, expires_at, revoked_at) VALUES ('session-1', 'hash', 1000, 9000, NULL)",
  );
  storage.sql.exec(
    "INSERT INTO write_limit (id, window_started_at, count) VALUES (1, 1500, 2)",
  );
  const insertTask =
    "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, ?, ?, ?, ?)";
  storage.sql.exec(
    insertTask,
    "task-inbox",
    "Plan the trip",
    "inbox",
    3000,
    null,
    1,
  );
  storage.sql.exec(
    insertTask,
    "task-done-1",
    "Organize a meetup",
    "done",
    2000,
    2600,
    2,
  );
  storage.sql.exec(
    insertTask,
    "task-done-2",
    "Pay the invoice",
    "done",
    2100,
    2800,
    2,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the first upgrade (next_actions)", () => {
  it("keeps every existing row, user metadata and the data version, and starts next_actions empty", async () => {
    await runInDurableObject(freshProbe(), (_instance, state) => {
      seedPopulatedVersionOne(state.storage);
      expect(schemaVersion(state.storage)).toBe(1);
      const before = snapshot(state.storage);
      expect(before["tasks"]).toHaveLength(3);

      applyMigrations(state.storage, userMigrations, options);

      expect(snapshot(state.storage)).toEqual(before);
      expect(schemaVersion(state.storage)).toBe(3);
      expect(rows(state.storage, "next_actions")).toEqual([]);
      const metadata = rows(state.storage, "metadata");
      expect(metadata).toEqual([{ id: 1, version: 7 }]);
    });
  });

  it("leaves schema and rows equal when the upgrade runs again on the same object", async () => {
    await runInDurableObject(freshProbe(), (_instance, state) => {
      seedPopulatedVersionOne(state.storage);
      applyMigrations(state.storage, userMigrations, options);
      const upgradedSchema = schema(state.storage);
      const upgradedRows = snapshot(state.storage);

      applyMigrations(state.storage, userMigrations, options);

      expect(schema(state.storage)).toEqual(upgradedSchema);
      expect(snapshot(state.storage)).toEqual(upgradedRows);
      expect(schemaVersion(state.storage)).toBe(3);
    });
  });

  it("gives a fresh object the same schema as an upgraded one", async () => {
    let upgraded: unknown[] = [];
    await runInDurableObject(freshProbe(), (_instance, state) => {
      seedPopulatedVersionOne(state.storage);
      applyMigrations(state.storage, userMigrations, options);
      upgraded = schema(state.storage);
    });
    await runInDurableObject(freshProbe(), (_instance, state) => {
      applyMigrations(state.storage, userMigrations, options);
      expect(schema(state.storage)).toEqual(upgraded);
      expect(schemaVersion(state.storage)).toBe(3);
    });
  });

  it("links an action to one capture, with open and completed orderings indexed", async () => {
    await runInDurableObject(freshProbe(), (_instance, state) => {
      seedPopulatedVersionOne(state.storage);
      applyMigrations(state.storage, userMigrations, options);
      const columns = state.storage.sql
        .exec<{ name: string; notnull: number; pk: number }>(
          "SELECT name, \"notnull\", pk FROM pragma_table_info('next_actions')",
        )
        .toArray();
      expect(columns.map((column) => column.name)).toEqual([
        "id",
        "source_task_id",
        "title",
        "created_at",
        "completed_at",
        "version",
      ]);
      expect(
        columns.find((column) => column.name === "completed_at")?.notnull,
      ).toBe(0);

      const insertAction =
        "INSERT INTO next_actions (id, source_task_id, title, created_at, completed_at, version) VALUES (?, ?, ?, ?, ?, 1)";
      state.storage.sql.exec(
        insertAction,
        "action-1",
        "task-inbox",
        "Book flights",
        4000,
        null,
      );
      expect(() => {
        state.storage.sql.exec(
          insertAction,
          "action-2",
          "task-inbox",
          "Again",
          4100,
          null,
        );
      }).toThrow();

      const indexes = state.storage.sql
        .exec<{ name: string }>(
          "SELECT name FROM pragma_index_list('next_actions') WHERE origin = 'c' ORDER BY name",
        )
        .toArray();
      expect(indexes.map((index) => index.name)).toEqual([
        "next_actions_done",
        "next_actions_open",
      ]);
    });
  });

  it("rolls a failing later step back and keeps the upgraded schema", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await runInDurableObject(freshProbe(), (_instance, state) => {
      seedPopulatedVersionOne(state.storage);
      applyMigrations(state.storage, userMigrations, options);
      const upgradedSchema = schema(state.storage);
      const broken = [
        ...userMigrations,
        {
          statements: [
            "CREATE TABLE later_table (id INTEGER)",
            "THIS IS NOT SQL",
          ],
        },
      ];

      expect(() => {
        applyMigrations(state.storage, broken, options);
      }).toThrow();

      expect(schema(state.storage)).toEqual(upgradedSchema);
      expect(schemaVersion(state.storage)).toBe(3);
      const lines = log.mock.calls
        .map((call) => String(call[0]))
        .filter((line) => line.includes("migration_failed"));
      expect(lines).toHaveLength(1);
      const parsed = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
      expect(parsed["event"]).toBe("migration_failed");
      expect(parsed["className"]).toBe("MigrationProbe");
      expect(parsed["step"]).toBe(4);
      expect(parsed["requestId"]).toBeNull();
      expect(typeof parsed["message"]).toBe("string");
    });
  });
});

describe("the second upgrade (MCP grants)", () => {
  const throughNextActions = userMigrations.slice(0, 2);

  function columnNames(storage: DurableObjectStorage, table: string) {
    return storage.sql
      .exec<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`)
      .toArray()
      .map((column) => column.name);
  }

  it("adds empty grant and pending-consent tables and changes no existing row or the data version", async () => {
    await runInDurableObject(freshProbe(), (_instance, state) => {
      seedPopulatedVersionOne(state.storage);
      applyMigrations(state.storage, throughNextActions, options);
      expect(schemaVersion(state.storage)).toBe(2);
      const before = snapshot(state.storage);

      applyMigrations(state.storage, userMigrations, options);

      expect(snapshot(state.storage)).toEqual(before);
      expect(schemaVersion(state.storage)).toBe(3);
      expect(rows(state.storage, "mcp_grants")).toEqual([]);
      expect(rows(state.storage, "mcp_pending_consents")).toEqual([]);
      expect(rows(state.storage, "metadata")).toEqual([{ id: 1, version: 7 }]);
      expect(columnNames(state.storage, "mcp_grants")).toEqual([
        "id",
        "client_name",
        "scopes",
        "created_at",
        "revoked_at",
        "provider_grant_id",
      ]);
      expect(columnNames(state.storage, "mcp_pending_consents")).toEqual([
        "id",
        "binding_hash",
        "authorization_url",
        "created_at",
        "expires_at",
      ]);
    });
  });

  it("replays to the same schema and rows, and matches a fresh object", async () => {
    let upgraded: unknown[] = [];
    await runInDurableObject(freshProbe(), (_instance, state) => {
      seedPopulatedVersionOne(state.storage);
      applyMigrations(state.storage, userMigrations, options);
      upgraded = schema(state.storage);
      const upgradedRows = snapshot(state.storage);
      applyMigrations(state.storage, userMigrations, options);
      expect(schema(state.storage)).toEqual(upgraded);
      expect(snapshot(state.storage)).toEqual(upgradedRows);
    });
    await runInDurableObject(freshProbe(), (_instance, state) => {
      applyMigrations(state.storage, userMigrations, options);
      expect(schema(state.storage)).toEqual(upgraded);
    });
  });

  it("indexes active grants only", async () => {
    await runInDurableObject(freshProbe(), (_instance, state) => {
      applyMigrations(state.storage, userMigrations, options);
      const indexes = state.storage.sql
        .exec<{ name: string }>(
          "SELECT name FROM pragma_index_list('mcp_grants') WHERE origin = 'c'",
        )
        .toArray();
      expect(indexes.map((index) => index.name)).toEqual(["mcp_grants_active"]);
    });
  });
});
