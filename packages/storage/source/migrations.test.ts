import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { directoryMigrations } from "./directory-migrations.ts";
import { applyMigrations, type MigrationStep } from "./migrations.ts";
import { userMigrations } from "./user-migrations.ts";

const listNames = `SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY name`;

function freshProbe() {
  return environment.MIGRATION_PROBE.getByName(crypto.randomUUID());
}

function names(storage: DurableObjectStorage): string[] {
  return storage.sql
    .exec<{ name: string }>(listNames)
    .toArray()
    .map((row) => row.name)
    .sort();
}

function schemaVersion(storage: DurableObjectStorage): number {
  return storage.sql
    .exec<{ version: number }>(
      "SELECT version FROM schema_version WHERE id = 1",
    )
    .one().version;
}

const failingSteps = (second: string[]): MigrationStep[] => [
  { statements: ["CREATE TABLE first_table (id INTEGER)"] },
  { statements: second },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("applyMigrations", () => {
  it("builds the User schema", async () => {
    await runInDurableObject(freshProbe(), (_instance, state) => {
      applyMigrations(state.storage, userMigrations, {
        className: "MigrationProbe",
      });
      expect(names(state.storage)).toEqual([
        "mcp_grants",
        "mcp_grants_active",
        "mcp_pending_consents",
        "metadata",
        "next_actions",
        "next_actions_done",
        "next_actions_open",
        "passkeys",
        "profile",
        "schema_version",
        "sessions",
        "tasks",
        "tasks_done",
        "tasks_inbox",
        "write_limit",
      ]);
      expect(schemaVersion(state.storage)).toBe(3);
      const rows = state.storage.sql
        .exec<{ version: number }>("SELECT version FROM metadata")
        .toArray();
      expect(rows).toEqual([{ version: 0 }]);
    });
  });

  it("builds the Directory schema", async () => {
    await runInDurableObject(freshProbe(), (_instance, state) => {
      applyMigrations(state.storage, directoryMigrations, {
        className: "MigrationProbe",
      });
      expect(names(state.storage)).toEqual([
        "identities",
        "identities_by_user",
        "schema_version",
        "sign_in_attempts",
        "users",
      ]);
      expect(schemaVersion(state.storage)).toBe(1);
    });
  });

  it("does nothing the second time", async () => {
    await runInDurableObject(freshProbe(), (_instance, state) => {
      const options = { className: "MigrationProbe" };
      applyMigrations(state.storage, userMigrations, options);
      applyMigrations(state.storage, userMigrations, options);
      const rows = state.storage.sql
        .exec<{ version: number }>("SELECT version FROM metadata")
        .toArray();
      expect(rows).toEqual([{ version: 0 }]);
      expect(schemaVersion(state.storage)).toBe(3);
    });
  });

  it("rolls back a failed step, logs it once and retries", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await runInDurableObject(freshProbe(), (_instance, state) => {
      const options = { className: "MigrationProbe" };
      const broken = failingSteps([
        "CREATE TABLE second_table (id INTEGER)",
        "THIS IS NOT SQL",
      ]);
      expect(() => {
        applyMigrations(state.storage, broken, options);
      }).toThrow();
      expect(names(state.storage)).toContain("first_table");
      expect(names(state.storage)).not.toContain("second_table");
      expect(schemaVersion(state.storage)).toBe(1);

      const lines = log.mock.calls
        .map((call) => String(call[0]))
        .filter((line) => line.includes("migration_failed"));
      expect(lines).toHaveLength(1);
      const parsed = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
      expect(parsed["event"]).toBe("migration_failed");
      expect(parsed["className"]).toBe("MigrationProbe");
      expect(parsed["step"]).toBe(2);
      expect(parsed["requestId"]).toBeNull();
      expect(parsed).not.toHaveProperty("status");

      const fixed = failingSteps(["CREATE TABLE second_table (id INTEGER)"]);
      expect(() => {
        applyMigrations(state.storage, fixed, options);
      }).not.toThrow();
      expect(names(state.storage)).toContain("second_table");
      expect(schemaVersion(state.storage)).toBe(2);
    });
  });

  it("logs the request id it is given", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await runInDurableObject(freshProbe(), (_instance, state) => {
      const broken = failingSteps(["THIS IS NOT SQL"]);
      expect(() => {
        applyMigrations(state.storage, broken, {
          className: "MigrationProbe",
          requestId: "req-1",
        });
      }).toThrow();
      const line = log.mock.calls
        .map((call) => String(call[0]))
        .find((text) => text.includes("migration_failed"));
      expect(JSON.parse(line ?? "{}")).toMatchObject({ requestId: "req-1" });
    });
  });
});
