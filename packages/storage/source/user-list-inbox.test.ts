import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";

type Row = {
  id: string;
  createdAt: number;
  status?: "inbox" | "done";
};

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

function insertRows(store: ReturnType<typeof freshStore>, rows: Row[]) {
  return runInDurableObject(store, (_instance, state) => {
    for (const row of rows) {
      const status = row.status ?? "inbox";
      state.storage.sql.exec(
        "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, ?, ?, ?, 1)",
        row.id,
        `title ${row.id}`,
        status,
        row.createdAt,
        status === "done" ? row.createdAt : null,
      );
    }
  });
}

function numberedRows(count: number, start = 1_000_000): Row[] {
  return Array.from({ length: count }, (_unused, index) => ({
    id: crypto.randomUUID(),
    createdAt: start - index * 1000,
  }));
}

async function pageThrough(
  store: ReturnType<typeof freshStore>,
  limit: number,
) {
  const pages: string[][] = [];
  let cursor: string | null = null;
  for (let guard = 0; guard < 20; guard += 1) {
    const page = await store.listInbox({ cursor, limit });
    pages.push(page.items.map((task) => task.id));
    if (page.nextCursor === null) return pages;
    cursor = page.nextCursor;
  }
  throw new Error("The list never ended.");
}

test("45 tasks page as 20, 20 and 5 with nothing repeated or missing", async () => {
  const store = freshStore();
  const rows = numberedRows(45);
  await insertRows(store, rows);
  const pages = await pageThrough(store, 20);
  expect(pages.map((page) => page.length)).toEqual([20, 20, 5]);
  expect(pages.flat()).toEqual(rows.map((row) => row.id));
});

test("exactly 20 tasks with a limit of 20 has no next cursor", async () => {
  const store = freshStore();
  await insertRows(store, numberedRows(20));
  const page = await store.listInbox({ cursor: null, limit: 20 });
  expect(page.items).toHaveLength(20);
  expect(page.nextCursor).toBeNull();
});

test("tasks created at the same time come back by ascending id across pages", async () => {
  const store = freshStore();
  const ids = [
    "00000000-0000-4000-8000-000000000003",
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
  ];
  await insertRows(
    store,
    ids.map((id) => ({ id, createdAt: 5000 })),
  );
  const pages = await pageThrough(store, 2);
  expect(pages).toEqual([ids.toSorted().slice(0, 2), ids.toSorted().slice(2)]);
});

test("a task newer than every row doesn't disturb page 2", async () => {
  const store = freshStore();
  const rows = numberedRows(30);
  await insertRows(store, rows);
  const first = await store.listInbox({ cursor: null, limit: 20 });
  await insertRows(store, [{ id: crypto.randomUUID(), createdAt: 9_000_000 }]);
  const second = await store.listInbox({ cursor: first.nextCursor, limit: 20 });
  expect(second.items.map((task) => task.id)).toEqual(
    rows.slice(20).map((row) => row.id),
  );
  expect(second.nextCursor).toBeNull();
});

test("the total stops at 1,000", async () => {
  const store = freshStore();
  await insertRows(store, numberedRows(1200));
  expect((await store.listInbox({ cursor: null, limit: 20 })).total).toBe(1000);
  expect(await store.inboxTotal()).toBe(1000);

  const small = freshStore();
  await insertRows(small, numberedRows(3));
  expect((await small.listInbox({ cursor: null, limit: 20 })).total).toBe(3);
  expect(await small.inboxTotal()).toBe(3);
});

test("done tasks are neither listed nor counted", async () => {
  const store = freshStore();
  const open = numberedRows(2);
  const finished = numberedRows(3, 500_000).map((row) => ({
    ...row,
    status: "done" as const,
  }));
  await insertRows(store, [...open, ...finished]);
  const page = await store.listInbox({ cursor: null, limit: 20 });
  expect(page.items.map((task) => task.id)).toEqual(open.map((row) => row.id));
  expect(page.total).toBe(2);
  expect(await store.inboxTotal()).toBe(2);
});

test("a task maps to the Task shape", async () => {
  const store = freshStore();
  const [row] = numberedRows(1);
  if (row === undefined) throw new Error("no row");
  await insertRows(store, [row]);
  const page = await store.listInbox({ cursor: null, limit: 20 });
  expect(page.items).toEqual([
    {
      id: row.id,
      title: `title ${row.id}`,
      status: "inbox",
      createdAt: row.createdAt,
      completedAt: null,
      version: 1,
    },
  ]);
});

test("a bad cursor is the first page, and the limit is clamped", async () => {
  const store = freshStore();
  await insertRows(store, numberedRows(150));
  const first = await store.listInbox({ cursor: null, limit: 20 });
  const garbage = await store.listInbox({ cursor: "garbage", limit: 20 });
  expect(garbage.items).toEqual(first.items);
  expect(
    (await store.listInbox({ cursor: null, limit: 0 })).items,
  ).toHaveLength(1);
  expect(
    (await store.listInbox({ cursor: null, limit: 1000 })).items,
  ).toHaveLength(100);
  expect(
    (await store.listInbox({ cursor: null, limit: Number.NaN })).items,
  ).toHaveLength(20);
});

test("reading never changes the version", async () => {
  const store = freshStore();
  await insertRows(store, numberedRows(3));
  const before = await store.getVersion();
  await store.listInbox({ cursor: null, limit: 20 });
  await store.inboxTotal();
  expect(await store.getVersion()).toBe(before);
});

test("a capture with a next action is neither listed nor counted", async () => {
  const store = freshStore();
  const [linked, open] = numberedRows(2);
  if (linked === undefined || open === undefined) throw new Error("no rows");
  await insertRows(store, [linked, open]);
  await runInDurableObject(store, (_instance, state) => {
    state.storage.sql.exec(
      "INSERT INTO next_actions (id, source_task_id, title, created_at, completed_at, version) VALUES (?, ?, 'Do it', 1, NULL, 1)",
      linked.id,
      linked.id,
    );
  });
  const page = await store.listInbox({ cursor: null, limit: 20 });
  expect(page.items.map((task) => task.id)).toEqual([open.id]);
  expect(page.total).toBe(1);
  expect(await store.inboxTotal()).toBe(1);
});
