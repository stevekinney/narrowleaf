import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";

type TaskRow = {
  id: string;
  title: string;
  status: string;
  created_at: number;
  completed_at: number | null;
  version: number;
};

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

type Store = ReturnType<typeof freshStore>;

function readTasks(store: Store): Promise<TaskRow[]> {
  return runInDurableObject(store, (_instance, state) =>
    state.storage.sql.exec<TaskRow>("SELECT * FROM tasks").toArray(),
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

test("a capture bumps the version by exactly one, including the first", async () => {
  const store = freshStore();
  const before = await store.getVersion();
  const id = crypto.randomUUID();
  const result = await store.captureToInbox(id, "Organize a meetup");
  const after = await store.getVersion();
  expect(after).toBe(before + 1);
  if (!("task" in result)) throw new Error("The capture didn't succeed.");
  expect(result.task).toMatchObject({
    id,
    title: "Organize a meetup",
    status: "inbox",
    completedAt: null,
    version: after,
  });
  const [row] = await readTasks(store);
  expect(row).toMatchObject({
    id,
    status: "inbox",
    completed_at: null,
    version: after,
  });
  expect(Math.abs(Date.now() - (row?.created_at ?? 0))).toBeLessThan(1000);
  expect((await readLimit(store))?.count).toBe(1);

  await store.captureToInbox(crypto.randomUUID(), "Another");
  expect(await store.getVersion()).toBe(after + 1);
});

test("the same id again returns the first task and changes nothing", async () => {
  const store = freshStore();
  const id = crypto.randomUUID();
  const first = await store.captureToInbox(id, "Renew passport");
  const version = await store.getVersion();
  const limit = await readLimit(store);
  const second = await store.captureToInbox(id, "Something else entirely");
  expect(second).toEqual(first);
  expect(await store.getVersion()).toBe(version);
  expect(await readLimit(store)).toEqual(limit);
  expect(await readTasks(store)).toHaveLength(1);
  expect((await readTasks(store))[0]?.title).toBe("Renew passport");
});

test("the title is stored normalized", async () => {
  const store = freshStore();
  const result = await store.captureToInbox(
    crypto.randomUUID(),
    " Renew\npassport ",
  );
  if (!("task" in result)) throw new Error("The capture didn't succeed.");
  expect(result.task.title).toBe("Renew passport");
  expect((await readTasks(store))[0]?.title).toBe("Renew passport");
});

test("a bad id or title returns a field error and writes nothing", async () => {
  const store = freshStore();
  const version = await store.getVersion();
  const goodId = crypto.randomUUID();
  const cases = [
    { id: "not-a-uuid", title: "A task", error: "invalid-id" },
    { id: goodId.toUpperCase(), title: "A task", error: "invalid-id" },
    { id: "", title: "A task", error: "invalid-id" },
    { id: goodId, title: "   ", error: "empty" },
    { id: goodId, title: "​", error: "empty" },
    { id: goodId, title: "a".repeat(501), error: "too-long" },
    { id: goodId, title: "👩‍💻".repeat(501), error: "too-long" },
  ];
  for (const { id, title, error } of cases) {
    expect(await store.captureToInbox(id, title)).toEqual({
      fieldErrors: { title: error },
    });
  }
  expect(await store.getVersion()).toBe(version);
  expect(await readTasks(store)).toEqual([]);
  expect(await readLimit(store)).toBeUndefined();
});

test("500 characters and 500 graphemes are accepted", async () => {
  const store = freshStore();
  for (const title of ["a".repeat(500), "👩‍💻".repeat(500)]) {
    const result = await store.captureToInbox(crypto.randomUUID(), title);
    expect("task" in result).toBe(true);
  }
});

test("at the write limit a new id is refused and an existing id still finds its task", async () => {
  const store = freshStore();
  const existingId = crypto.randomUUID();
  await store.captureToInbox(existingId, "Already here");
  await setLimit(store, 120);
  const version = await store.getVersion();

  const refused = await store.captureToInbox(
    crypto.randomUUID(),
    "One too many",
  );
  if (!("status" in refused)) throw new Error("The capture wasn't refused.");
  expect(refused.status).toBe(429);
  expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  expect(refused.retryAfterSeconds).toBeLessThanOrEqual(60);
  expect(await store.getVersion()).toBe(version);
  expect(await readTasks(store)).toHaveLength(1);
  expect((await readLimit(store))?.count).toBe(120);

  const found = await store.captureToInbox(existingId, "Ignored");
  expect(found).toMatchObject({
    task: { id: existingId, title: "Already here" },
  });
});

test("the 121st new capture inside a minute is refused after 120 succeed", async () => {
  const store = freshStore();
  for (let index = 0; index < 120; index += 1) {
    const result = await store.captureToInbox(
      crypto.randomUUID(),
      `Task ${String(index)}`,
    );
    expect("task" in result).toBe(true);
  }
  const refused = await store.captureToInbox(crypto.randomUUID(), "The 121st");
  expect(refused).toMatchObject({ status: 429 });
  expect(await readTasks(store)).toHaveLength(120);
});
