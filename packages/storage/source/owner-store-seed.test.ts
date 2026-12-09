import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

test("seedSampleTasks adds inbox tasks, newest first, in one version bump", async () => {
  const store = freshStore();
  const before = await store.getVersion();
  const added = await store.seedSampleTasks(["a", "b", "c"]);
  expect(added).toBe(3);
  const after = await store.getVersion();
  expect(after).toBe(before + 1);

  const rows = await runInDurableObject(store, (_instance, state) =>
    state.storage.sql
      .exec<{
        id: string;
        title: string;
        status: string;
        created_at: number;
        version: number;
      }>(
        "SELECT id, title, status, created_at, version FROM tasks ORDER BY created_at DESC",
      )
      .toArray(),
  );
  expect(rows.map((row) => row.title)).toEqual(["a", "b", "c"]);
  expect(rows.every((row) => row.status === "inbox")).toBe(true);
  expect(rows.every((row) => row.version === after)).toBe(true);
  expect(new Set(rows.map((row) => row.id)).size).toBe(3);
  for (const row of rows) expect(row.id).toMatch(uuidPattern);
  const [first, second, third] = rows;
  expect((first?.created_at ?? 0) - (second?.created_at ?? 0)).toBe(60_000);
  expect((second?.created_at ?? 0) - (third?.created_at ?? 0)).toBe(60_000);
});
