import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";

type TaskRow = {
  id: string;
  status: string;
  completed_at: number | null;
  version: number;
};

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

type Store = ReturnType<typeof freshStore>;

function addInboxTask(store: Store): Promise<string> {
  const id = crypto.randomUUID();
  return runInDurableObject(store, (_instance, state) => {
    state.storage.sql.exec(
      "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, 'A task', 'inbox', ?, NULL, 1)",
      id,
      Date.now(),
    );
    return id;
  });
}

function readTasks(store: Store): Promise<TaskRow[]> {
  return runInDurableObject(store, (_instance, state) =>
    state.storage.sql
      .exec<TaskRow>("SELECT id, status, completed_at, version FROM tasks")
      .toArray(),
  );
}

function readLimit(
  store: Store,
): Promise<{ window_started_at: number; count: number } | undefined> {
  return runInDurableObject(
    store,
    (_instance, state) =>
      state.storage.sql
        .exec<{
          window_started_at: number;
          count: number;
        }>("SELECT window_started_at, count FROM write_limit")
        .toArray()[0],
  );
}

function setLimit(store: Store, count: number): Promise<void> {
  return runInDurableObject(store, (_instance, state) => {
    state.storage.sql.exec(
      "INSERT OR REPLACE INTO write_limit (id, window_started_at, count) VALUES (1, ?, ?)",
      Date.now(),
      count,
    );
  });
}

test("completing a task bumps the version once and stamps the task", async () => {
  const store = freshStore();
  const id = await addInboxTask(store);
  const before = await store.getVersion();
  const earliest = Date.now();
  const result = await store.completeTask(id);
  const latest = Date.now();
  const after = await store.getVersion();

  expect(after).toBe(before + 1);
  if (!("task" in result)) throw new Error("The completion didn't succeed.");
  expect(result.alreadyDone).toBe(false);
  expect(result.task).toMatchObject({ id, status: "done", version: after });
  const [row] = await readTasks(store);
  expect(row).toMatchObject({ id, status: "done", version: after });
  expect(row?.completed_at).toBeGreaterThanOrEqual(earliest);
  expect(row?.completed_at).toBeLessThanOrEqual(latest);
  expect(result.task.completedAt).toBe(row?.completed_at);
  expect((await readLimit(store))?.count).toBe(1);
});

test("completing again says it was already done and changes nothing", async () => {
  const store = freshStore();
  const id = await addInboxTask(store);
  const first = await store.completeTask(id);
  const version = await store.getVersion();
  const limit = await readLimit(store);
  const rows = await readTasks(store);

  const second = await store.completeTask(id);
  expect(second).toEqual({
    task: "task" in first ? first.task : null,
    alreadyDone: true,
  });
  expect(await store.getVersion()).toBe(version);
  expect(await readLimit(store)).toEqual(limit);
  expect(await readTasks(store)).toEqual(rows);
});

test("an unknown id and an id that isn't a UUID are a 404 and change nothing", async () => {
  const store = freshStore();
  const id = await addInboxTask(store);
  const version = await store.getVersion();
  for (const unknown of [
    crypto.randomUUID(),
    "not-a-uuid",
    "",
    id.toUpperCase(),
  ]) {
    expect(await store.completeTask(unknown)).toEqual({ status: 404 });
  }
  expect(await store.getVersion()).toBe(version);
  expect((await readTasks(store))[0]?.status).toBe("inbox");
  expect(await readLimit(store)).toBeUndefined();
});

test("at the write limit an inbox task is refused, and a done task still answers", async () => {
  const store = freshStore();
  const doneId = await addInboxTask(store);
  await store.completeTask(doneId);
  const openId = await addInboxTask(store);
  await setLimit(store, 120);
  const version = await store.getVersion();

  const refused = await store.completeTask(openId);
  if (!("status" in refused) || refused.status !== 429) {
    throw new Error("The completion wasn't refused.");
  }
  expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  expect(refused.retryAfterSeconds).toBeLessThanOrEqual(60);
  expect(await store.getVersion()).toBe(version);
  const rows = await readTasks(store);
  expect(rows.find((row) => row.id === openId)).toMatchObject({
    status: "inbox",
    completed_at: null,
    version: 1,
  });
  expect((await readLimit(store))?.count).toBe(120);

  const again = await store.completeTask(doneId);
  expect(again).toMatchObject({ alreadyDone: true });
  expect(await store.getVersion()).toBe(version);
});
