// Transactional, additive schema migrations, applied per object
// (documentation/decisions/0017-additive-transactional-schema-migrations.md).
export type MigrationStep = { statements: string[] };

type MigrationOptions = { className: string; requestId?: string | null };

function currentVersion(storage: DurableObjectStorage): number {
  storage.sql.exec(
    "CREATE TABLE IF NOT EXISTS schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)",
  );
  const row = storage.sql
    .exec<{ version: number }>(
      "SELECT version FROM schema_version WHERE id = 1",
    )
    .toArray()[0];
  return row?.version ?? 0;
}

export function applyMigrations(
  storage: DurableObjectStorage,
  steps: readonly MigrationStep[],
  options: MigrationOptions,
): void {
  const version = currentVersion(storage);
  steps.forEach((step, index) => {
    const number = index + 1;
    if (number <= version) return;
    try {
      storage.transactionSync(() => {
        for (const statement of step.statements) storage.sql.exec(statement);
        storage.sql.exec(
          "INSERT INTO schema_version (id, version) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET version = excluded.version",
          number,
        );
      });
    } catch (error) {
      console.log(
        JSON.stringify({
          event: "migration_failed",
          requestId: options.requestId ?? null,
          className: options.className,
          step: number,
          message: error instanceof Error ? error.message : String(error),
        }),
      );
      throw error;
    }
  });
}
