import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

type Store = ReturnType<typeof freshStore>;

function addInboxTask(store: Store, title = "Organize a meetup") {
  const id = crypto.randomUUID();
  return runInDurableObject(store, (_instance, state) => {
    state.storage.sql.exec(
      "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, 'inbox', ?, NULL, 1)",
      id,
      title,
      Date.now(),
    );
    return id;
  });
}

type StoredAction = {
  id: string;
  source_task_id: string;
  title: string;
  completed_at: number | null;
  version: number;
};

function readActions(store: Store): Promise<StoredAction[]> {
  return runInDurableObject(store, (_instance, state) =>
    state.storage.sql
      .exec<StoredAction>(
        "SELECT id, source_task_id, title, completed_at, version FROM next_actions",
      )
      .toArray(),
  );
}

function readTaskRow(store: Store, id: string) {
  return runInDurableObject(
    store,
    (_instance, state) =>
      state.storage.sql
        .exec<{
          title: string;
          status: string;
          completed_at: number | null;
          version: number;
        }>(
          "SELECT title, status, completed_at, version FROM tasks WHERE id = ?",
          id,
        )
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

test("clarifying links one action to the capture, bumps the version once and leaves the capture alone", async () => {
  const store = freshStore();
  const id = await addInboxTask(store);
  const before = await store.getVersion();
  const result = await store.clarifyCapture(
    id,
    "  Email the venue about dates  ",
  );
  if (!("action" in result)) throw new Error("The clarify didn't succeed.");
  expect(await store.getVersion()).toBe(before + 1);
  expect(result.action).toMatchObject({
    id,
    title: "Email the venue about dates",
    status: "inbox",
    completedAt: null,
    version: before + 1,
  });
  expect(await readActions(store)).toEqual([
    {
      id,
      source_task_id: id,
      title: "Email the venue about dates",
      completed_at: null,
      version: before + 1,
    },
  ]);
  expect(await readTaskRow(store, id)).toEqual({
    title: "Organize a meetup",
    status: "inbox",
    completed_at: null,
    version: 1,
  });
});

test("a linked capture leaves the Inbox list and total but stays in the table", async () => {
  const store = freshStore();
  const linked = await addInboxTask(store, "Linked");
  const open = await addInboxTask(store, "Still open");
  await store.clarifyCapture(linked, "Do the thing");
  const page = await store.listInbox({ cursor: null, limit: 20 });
  expect(page.items.map((task) => task.id)).toEqual([open]);
  expect(page.total).toBe(1);
  expect(await store.inboxTotal()).toBe(1);
  expect(await store.findOpenCapture(linked)).toBeNull();
  expect(await store.findOpenCapture(open)).toMatchObject({ id: open });
  expect(await readTaskRow(store, linked)).toMatchObject({ title: "Linked" });
});

test("a repeat returns the action already made, with the first wording, and writes nothing", async () => {
  const store = freshStore();
  const id = await addInboxTask(store);
  const first = await store.clarifyCapture(id, "First wording");
  const version = await store.getVersion();
  const second = await store.clarifyCapture(id, "Second wording");
  expect(second).toEqual(first);
  expect(await store.getVersion()).toBe(version);
  expect(await readActions(store)).toHaveLength(1);
  const empty = await store.clarifyCapture(id, "");
  expect(empty).toEqual(first);
});

test("two concurrent submits for one capture make one action with the first wording", async () => {
  const store = freshStore();
  const id = await addInboxTask(store);
  const before = await store.getVersion();
  const [first, second] = await Promise.all([
    store.clarifyCapture(id, "Wording A"),
    store.clarifyCapture(id, "Wording B"),
  ]);
  expect(first).toEqual(second);
  expect(await readActions(store)).toHaveLength(1);
  expect(await store.getVersion()).toBe(before + 1);
});

test("an empty or too-long title is a field error and writes nothing", async () => {
  const store = freshStore();
  const id = await addInboxTask(store);
  const version = await store.getVersion();
  expect(await store.clarifyCapture(id, "   ")).toEqual({
    fieldErrors: { title: "empty" },
  });
  expect(await store.clarifyCapture(id, "x".repeat(501))).toEqual({
    fieldErrors: { title: "too-long" },
  });
  expect(await store.getVersion()).toBe(version);
  expect(await readActions(store)).toEqual([]);
});

test("a missing capture, a non-UUID and a capture already done are a 404 that writes nothing", async () => {
  const store = freshStore();
  const done = await addInboxTask(store);
  await store.completeTask(done);
  const version = await store.getVersion();
  for (const id of [crypto.randomUUID(), "not-a-uuid", ""]) {
    expect(await store.clarifyCapture(id, "Anything")).toEqual({
      status: 404,
      sourceCompleted: false,
    });
  }
  expect(await store.clarifyCapture(done, "Anything")).toEqual({
    status: 404,
    sourceCompleted: true,
  });
  expect(await store.getVersion()).toBe(version);
  expect(await readActions(store)).toEqual([]);
});

test("another person's capture id is a 404 in this store", async () => {
  const alex = freshStore();
  const sam = freshStore();
  const id = await addInboxTask(alex);
  expect(await sam.clarifyCapture(id, "Mine now")).toEqual({
    status: 404,
    sourceCompleted: false,
  });
  expect(await readActions(alex)).toEqual([]);
  expect(await readActions(sam)).toEqual([]);
});

test("at the write limit a first clarify is refused and a repeat still answers", async () => {
  const store = freshStore();
  const made = await addInboxTask(store);
  await store.clarifyCapture(made, "Done already");
  const open = await addInboxTask(store);
  await setLimit(store, 120);
  const version = await store.getVersion();
  const refused = await store.clarifyCapture(open, "Too soon");
  if (!("status" in refused) || refused.status !== 429) {
    throw new Error("The clarify wasn't refused.");
  }
  expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  expect(await store.getVersion()).toBe(version);
  expect(await readActions(store)).toHaveLength(1);
  expect(await store.clarifyCapture(made, "Done already")).toMatchObject({
    action: { id: made },
  });
});

test("completing a linked capture as a task is a 404 and never completes the action", async () => {
  const store = freshStore();
  const id = await addInboxTask(store);
  await store.clarifyCapture(id, "Do the thing");
  const version = await store.getVersion();
  expect(await store.completeTask(id)).toEqual({ status: 404 });
  expect(await store.getVersion()).toBe(version);
  expect(await readTaskRow(store, id)).toMatchObject({ status: "inbox" });
  expect((await readActions(store))[0]?.completed_at).toBeNull();
});

test("completing an action stamps it and bumps the version once; a repeat changes nothing", async () => {
  const store = freshStore();
  const id = await addInboxTask(store);
  await store.clarifyCapture(id, "Do the thing");
  const before = await store.getVersion();
  const first = await store.completeNextAction(id);
  if (!("task" in first)) throw new Error("The completion didn't succeed.");
  expect(first.alreadyDone).toBe(false);
  expect(first.task).toMatchObject({
    id,
    title: "Do the thing",
    status: "done",
    version: before + 1,
  });
  expect(await store.getVersion()).toBe(before + 1);
  const [row] = await readActions(store);
  expect(row?.completed_at).toBe(first.task.completedAt);

  const second = await store.completeNextAction(id);
  expect(second).toEqual({ task: first.task, alreadyDone: true });
  expect(await store.getVersion()).toBe(before + 1);
  expect((await readTaskRow(store, id))?.status).toBe("inbox");
});

test("an unknown, foreign or non-UUID action id is a 404, and a limit refuses an open action", async () => {
  const alex = freshStore();
  const sam = freshStore();
  const id = await addInboxTask(alex);
  await alex.clarifyCapture(id, "Alex's action");
  for (const unknown of [crypto.randomUUID(), "not-a-uuid", ""]) {
    expect(await alex.completeNextAction(unknown)).toEqual({ status: 404 });
  }
  expect(await sam.completeNextAction(id)).toEqual({ status: 404 });
  expect((await readActions(alex))[0]?.completed_at).toBeNull();
  await setLimit(alex, 120);
  const refused = await alex.completeNextAction(id);
  expect(refused).toMatchObject({ status: 429 });
});

test("Focus lists open actions newest first and stops listing a completed one", async () => {
  const store = freshStore();
  const ids: string[] = [];
  for (let index = 0; index < 3; index += 1) {
    const id = await addInboxTask(store, `Capture ${String(index)}`);
    await store.clarifyCapture(id, `Action ${String(index)}`);
    ids.push(id);
    await new Promise((resolve) => setTimeout(resolve, 3));
  }
  const page = await store.listFocus({ cursor: null, limit: 20 });
  expect(page.items.map((action) => action.title)).toEqual([
    "Action 2",
    "Action 1",
    "Action 0",
  ]);
  expect(page.total).toBe(3);
  await store.completeNextAction(ids[1] ?? "");
  const after = await store.listFocus({ cursor: null, limit: 20 });
  expect(after.items.map((action) => action.title)).toEqual([
    "Action 2",
    "Action 0",
  ]);
  expect(after.total).toBe(2);
});

test("Focus pages with a cursor and clamps like the Inbox, and reading never bumps the version", async () => {
  const store = freshStore();
  for (let index = 0; index < 5; index += 1) {
    const id = await addInboxTask(store, `Capture ${String(index)}`);
    await store.clarifyCapture(id, `Action ${String(index)}`);
  }
  const version = await store.getVersion();
  const seen: string[] = [];
  let cursor: string | null = null;
  for (let guard = 0; guard < 10; guard += 1) {
    const page = await store.listFocus({ cursor, limit: 2 });
    seen.push(...page.items.map((action) => action.id));
    if (page.nextCursor === null) break;
    cursor = page.nextCursor;
  }
  expect(new Set(seen).size).toBe(5);
  expect(seen).toHaveLength(5);
  expect(
    (await store.listFocus({ cursor: "garbage", limit: 2 })).items,
  ).toHaveLength(2);
  expect(await store.getVersion()).toBe(version);
});
