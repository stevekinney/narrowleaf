import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { encodeCursor } from "@narrowleaf/domain/cursor";
import { expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

const origin = "http://example.com";

function getInbox(cookie?: string, search = "") {
  return exports.default.fetch(`${origin}/inbox${search}`, {
    redirect: "manual",
    headers: cookie === undefined ? {} : { Cookie: cookie },
  });
}

function cursorQuery(cursor: string): string {
  return `?cursor=${encodeURIComponent(cursor)}`;
}

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

type NewTask = { id: string; title: string; createdAt: number };

/** `count` open tasks, newest first by id order, each a second apart. */
function newTasks(count: number): NewTask[] {
  return Array.from({ length: count }, (_unused, index) => ({
    id: crypto.randomUUID(),
    title: `Task ${String(index + 1)}`,
    createdAt: 10_000_000 - index * 1000,
  }));
}

function addTasks(ownerId: string, tasks: NewTask[]) {
  return runInDurableObject(storeFor(ownerId), (_instance, state) => {
    for (const task of tasks) {
      state.storage.sql.exec(
        "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, 'inbox', ?, NULL, 1)",
        task.id,
        task.title,
        task.createdAt,
      );
    }
  });
}

function rowCount(html: string): number {
  return html.match(/<li /g)?.length ?? 0;
}

function pagesNavigation(html: string): string {
  const navigation = /<nav aria-label="Pages".*?<\/nav>/s.exec(html);
  if (navigation === null) throw new Error("There is no Pages navigation.");
  return navigation[0];
}

function hasOlderTasksLink(html: string): boolean {
  return /<a [^>]*>Older tasks</.test(html);
}

test("signed out, the Inbox goes to sign in and back", async () => {
  const response = await getInbox();
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe("/sign-in?return=%2Finbox");
});

test("1,200 tasks show 999+ in the badge and in both page summaries", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await addTasks(ownerId, newTasks(1200));
  const first = await (await getInbox(cookie)).text();
  expect(first).toContain("999+");
  expect(first).toContain(", more than 999 tasks");
  expect(first).toContain("Newest 20 of 999+");

  const { nextCursor } = await storeFor(ownerId).listInbox({
    cursor: null,
    limit: 20,
  });
  if (nextCursor === null) throw new Error("There is no next page.");
  const second = await (await getInbox(cookie, cursorQuery(nextCursor))).text();
  expect(second).toContain("Older tasks · 999+ in all");
});

test("the page behind the newest task's cursor has the rest and a way back", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const tasks = newTasks(3);
  await addTasks(ownerId, tasks);
  const [newest] = tasks;
  if (newest === undefined) throw new Error("No tasks.");
  const cursor = encodeCursor({
    timestamp: newest.createdAt,
    id: newest.id,
  });
  const response = await getInbox(cookie, cursorQuery(cursor));
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(rowCount(html)).toBe(2);
  expect(html).toContain("Older tasks · 3 in all");
  expect(html).toContain(">Newest<");
  expect(hasOlderTasksLink(html)).toBe(false);
});

test("a cursor past the oldest task goes back to the first page", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const tasks = newTasks(3);
  await addTasks(ownerId, tasks);
  const oldest = tasks.at(-1);
  if (oldest === undefined) throw new Error("No tasks.");
  const cursor = encodeCursor({
    timestamp: oldest.createdAt,
    id: oldest.id,
  });
  const response = await getInbox(cookie, cursorQuery(cursor));
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe("/inbox");
});

test("an empty Inbox is the empty state, with or without a cursor", async () => {
  const { cookie } = await createSignedInPerson();
  const cursor = encodeCursor({
    timestamp: 5000,
    id: crypto.randomUUID(),
  });
  const redirected = await getInbox(cookie, cursorQuery(cursor));
  expect(redirected.status).toBe(302);
  expect(redirected.headers.get("Location")).toBe("/inbox");

  for (const response of [await getInbox(cookie), await getInbox(cookie)]) {
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Your Inbox is clear");
    expect(html).not.toContain('aria-label="Pages"');
  }
});

test("a later page puts the summary first, then Newest, then Older tasks", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await addTasks(ownerId, newTasks(45));
  const { nextCursor } = await storeFor(ownerId).listInbox({
    cursor: null,
    limit: 20,
  });
  if (nextCursor === null) throw new Error("There is no next page.");
  const html = await (await getInbox(cookie, cursorQuery(nextCursor))).text();
  const navigation = pagesNavigation(html);
  expect(navigation).toMatch(
    /^<nav aria-label="Pages"[^>]*><span class="text-sm text-muted-foreground">Older tasks · 45 in all<\/span><div class="flex items-center gap-2"><a /,
  );
  const newest = navigation.indexOf(">Newest<");
  const older = navigation.lastIndexOf("Older tasks<");
  expect(newest).toBeGreaterThan(-1);
  expect(older).toBeGreaterThan(newest);
});

test("a title is escaped and rendered with dir auto", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await addTasks(ownerId, [
    {
      id: crypto.randomUUID(),
      title: "<img src=x onerror=alert(1)>",
      createdAt: 5000,
    },
  ]);
  const html = await (await getInbox(cookie)).text();
  expect(html).not.toContain("<img src=x");
  expect(html).toMatch(
    /<label [^>]*dir="auto"[^>]*>&lt;img src=x onerror=alert\(1\)&gt;<\/label>/,
  );
});

test("an object with no profile is a 500 with a request id", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec("DELETE FROM profile");
  });
  const response = await getInbox(cookie);
  expect(response.status).toBe(500);
  expect(await response.text()).toContain("req ");
});

test("each stored row has a Clarify link named for its task, and a clarified capture is gone with its count", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const [first, second] = newTasks(2);
  if (first === undefined || second === undefined) throw new Error("No tasks.");
  await addTasks(ownerId, [first, second]);
  const html = await (await getInbox(cookie)).text();
  expect(html).toContain(`href="/inbox/${first.id}/clarify"`);
  expect(html).toContain(`href="/inbox/${second.id}/clarify"`);
  expect(html).toContain(`aria-label="Clarify ${first.title}"`);
  expect(html).toContain(", 2 tasks");

  await storeFor(ownerId).clarifyCapture(first.id, "Do the thing");
  const after = await (await getInbox(cookie)).text();
  expect(after).not.toContain(first.title);
  expect(after).not.toContain(`/inbox/${first.id}/clarify`);
  expect(after).toContain(second.title);
  expect(after).toContain(", 1 task");
});

function getLiveRead(cookie?: string, search = "") {
  return exports.default.fetch(
    `${origin}/inbox.data?_routes=routes%2Finbox&live-refresh=1${search}`,
    {
      redirect: "manual",
      headers: cookie === undefined ? {} : { Cookie: cookie },
    },
  );
}

test("the page carries the version it was read at, and a later write moves it", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const before = await storeFor(ownerId).inboxPage({ cursor: null, limit: 1 });
  const first = await (await getInbox(cookie)).text();
  expect(first).toContain(`version\\",${String(before.version)}`);
  await storeFor(ownerId).captureToInbox(crypto.randomUUID(), "Moves it");
  const after = await storeFor(ownerId).inboxPage({ cursor: null, limit: 1 });
  expect(after.version).toBeGreaterThan(before.version);
  const second = await (await getInbox(cookie)).text();
  expect(second).toContain(`version\\",${String(after.version)}`);
});

test("a background read returns the page as data, while the same data URL without the marker redirects when signed out", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const title = `Live ${crypto.randomUUID()}`;
  await storeFor(ownerId).captureToInbox(crypto.randomUUID(), title);
  const response = await getLiveRead(cookie);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain(title);

  const ordinary = await exports.default.fetch(`${origin}/inbox.data`, {
    redirect: "manual",
  });
  expect(await ordinary.text()).toContain("/sign-in");
});

test("a background read with no session says so as data, with no redirect and no cookie change", async () => {
  const response = await getLiveRead();
  expect(await response.text()).toContain("session-ended");
  expect(response.headers.get("Location")).toBeNull();
  expect(response.headers.get("Set-Cookie")).toBeNull();
});

test("a background read stays on a later page that has emptied instead of redirecting", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const tasks = newTasks(2);
  await addTasks(ownerId, tasks);
  const oldest = tasks.at(-1);
  if (oldest === undefined) throw new Error("No tasks.");
  const cursor = encodeCursor({ timestamp: oldest.createdAt, id: oldest.id });
  const response = await getLiveRead(
    cookie,
    `&cursor=${encodeURIComponent(cursor)}`,
  );
  const text = await response.text();
  expect(text).not.toContain("session-ended");
  expect(text).toContain("onLaterPage");
});
