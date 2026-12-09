import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";

type Row = {
  id: string;
  completedAt: number;
  status?: "inbox" | "done";
};

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

function insertRows(store: ReturnType<typeof freshStore>, rows: Row[]) {
  return runInDurableObject(store, (_instance, state) => {
    for (const row of rows) {
      const status = row.status ?? "done";
      state.storage.sql.exec(
        "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, ?, ?, ?, 1)",
        row.id,
        `title ${row.id}`,
        status,
        row.completedAt - 500,
        status === "done" ? row.completedAt : null,
      );
    }
  });
}

/** Newest first: each row completed a second before the one above it. */
function numberedRows(count: number, start = 1_000_000): Row[] {
  return Array.from({ length: count }, (_unused, index) => ({
    id: crypto.randomUUID(),
    completedAt: start - index * 1000,
  }));
}

async function pageThrough(
  store: ReturnType<typeof freshStore>,
  limit: number,
) {
  const pages: string[][] = [];
  let cursor: string | null = null;
  for (let guard = 0; guard < 20; guard += 1) {
    const page = await store.listDone({ cursor, limit });
    pages.push(page.items.map((task) => task.id));
    if (page.nextCursor === null) return pages;
    cursor = page.nextCursor;
  }
  throw new Error("The list never ended.");
}

test("45 done tasks page as 20, 20 and 5 by completion time, with nothing repeated or missing", async () => {
  const store = freshStore();
  const rows = numberedRows(45);
  await insertRows(store, rows);
  const pages = await pageThrough(store, 20);
  expect(pages.map((page) => page.length)).toEqual([20, 20, 5]);
  expect(pages.flat()).toEqual(rows.map((row) => row.id));
  const last = await store.listDone({
    cursor: (await store.listDone({ cursor: null, limit: 40 })).nextCursor,
    limit: 20,
  });
  expect(last.nextCursor).toBeNull();
});

test("the order is by completion time, not by creation time or insertion order", async () => {
  const store = freshStore();
  const [newest, middle, oldest] = numberedRows(3);
  if (newest === undefined || middle === undefined || oldest === undefined) {
    throw new Error("no rows");
  }
  await insertRows(store, [oldest, newest, middle]);
  const page = await store.listDone({ cursor: null, limit: 20 });
  expect(page.items.map((task) => task.id)).toEqual([
    newest.id,
    middle.id,
    oldest.id,
  ]);
});

test("exactly 20 done tasks with a limit of 20 has no next cursor", async () => {
  const store = freshStore();
  await insertRows(store, numberedRows(20));
  const page = await store.listDone({ cursor: null, limit: 20 });
  expect(page.items).toHaveLength(20);
  expect(page.nextCursor).toBeNull();
});

test("tasks completed at the same time come back by ascending id across pages", async () => {
  const store = freshStore();
  const ids = [
    "00000000-0000-4000-8000-000000000003",
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
  ];
  await insertRows(
    store,
    ids.map((id) => ({ id, completedAt: 5000 })),
  );
  const pages = await pageThrough(store, 2);
  expect(pages).toEqual([ids.toSorted().slice(0, 2), ids.toSorted().slice(2)]);
});

test("completing a newer task between page 1 and page 2 neither repeats nor skips a row", async () => {
  const store = freshStore();
  const rows = numberedRows(30);
  await insertRows(store, rows);
  const first = await store.listDone({ cursor: null, limit: 20 });
  const arriving = crypto.randomUUID();
  await store.captureToInbox(arriving, "Finished meanwhile");
  expect(await store.completeTask(arriving)).toMatchObject({
    alreadyDone: false,
  });
  const second = await store.listDone({ cursor: first.nextCursor, limit: 20 });
  expect(second.items.map((task) => task.id)).toEqual(
    rows.slice(20).map((row) => row.id),
  );
  expect(second.nextCursor).toBeNull();
  const fresh = await store.listDone({ cursor: null, limit: 20 });
  expect(fresh.items[0]?.id).toBe(arriving);
});

test("the total stops at 1,000", async () => {
  const store = freshStore();
  await insertRows(store, numberedRows(1200));
  expect((await store.listDone({ cursor: null, limit: 20 })).total).toBe(1000);

  const small = freshStore();
  await insertRows(small, numberedRows(3));
  expect((await small.listDone({ cursor: null, limit: 20 })).total).toBe(3);
});

test("inbox tasks are neither listed nor counted", async () => {
  const store = freshStore();
  const finished = numberedRows(2);
  const open = numberedRows(3, 500_000).map((row) => ({
    ...row,
    status: "inbox" as const,
  }));
  await insertRows(store, [...finished, ...open]);
  const page = await store.listDone({ cursor: null, limit: 20 });
  expect(page.items.map((task) => task.id)).toEqual(
    finished.map((row) => row.id),
  );
  expect(page.total).toBe(2);
});

test("a done task maps to the Task shape", async () => {
  const store = freshStore();
  const [row] = numberedRows(1);
  if (row === undefined) throw new Error("no row");
  await insertRows(store, [row]);
  const page = await store.listDone({ cursor: null, limit: 20 });
  expect(page.items).toEqual([
    {
      id: row.id,
      title: `title ${row.id}`,
      status: "done",
      createdAt: row.completedAt - 500,
      completedAt: row.completedAt,
      version: 1,
    },
  ]);
});

test("a bad cursor is the first page, and the limit is clamped", async () => {
  const store = freshStore();
  await insertRows(store, numberedRows(150));
  const first = await store.listDone({ cursor: null, limit: 20 });
  const garbage = await store.listDone({ cursor: "garbage", limit: 20 });
  expect(garbage.items).toEqual(first.items);
  expect((await store.listDone({ cursor: null, limit: 0 })).items).toHaveLength(
    1,
  );
  expect(
    (await store.listDone({ cursor: null, limit: 1000 })).items,
  ).toHaveLength(100);
  expect(
    (await store.listDone({ cursor: null, limit: Number.NaN })).items,
  ).toHaveLength(20);
});

test("reading never changes the version", async () => {
  const store = freshStore();
  await insertRows(store, numberedRows(3));
  const before = await store.getVersion();
  await store.listDone({ cursor: null, limit: 20 });
  expect(await store.getVersion()).toBe(before);
});
