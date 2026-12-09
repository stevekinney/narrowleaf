import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { encodeCursor } from "@narrowleaf/domain/cursor";
import { expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

const origin = "http://example.com";

function getDone(cookie?: string, search = "") {
  return exports.default.fetch(`${origin}/inbox/done${search}`, {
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

type DoneTask = { id: string; title: string; completedAt: number };

/** `count` done tasks, newest first, each a second apart, titled `<prefix> <n>`. */
function doneTasks(
  count: number,
  options: { prefix?: string; newestAt?: number } = {},
): DoneTask[] {
  const prefix = options.prefix ?? "Task";
  const newestAt = options.newestAt ?? 10_000_000;
  return Array.from({ length: count }, (_unused, index) => ({
    id: crypto.randomUUID(),
    title: `${prefix} ${String(index + 1)}`,
    completedAt: newestAt - index * 1000,
  }));
}

function addDoneTasks(ownerId: string, tasks: DoneTask[]) {
  return runInDurableObject(storeFor(ownerId), (_instance, state) => {
    for (const task of tasks) {
      state.storage.sql.exec(
        "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, 'done', ?, ?, 1)",
        task.id,
        task.title,
        task.completedAt - 500,
        task.completedAt,
      );
    }
  });
}

function rowCount(html: string): number {
  return html.match(/<li /g)?.length ?? 0;
}

function hasOlderLink(html: string): boolean {
  return /<a [^>]*>Older</.test(html);
}

test("signed out, Done goes to sign in and back", async () => {
  const response = await getDone();
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe(
    "/sign-in?return=%2Finbox%2Fdone",
  );
});

test("with nothing done the page is the empty state, and has no paging and no footer", async () => {
  const { cookie } = await createSignedInPerson();
  const response = await getDone(cookie);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain("<title>Done · Inbox · Narrowleaf</title>");
  expect(html).toMatch(/<h2[^>]*>Nothing done yet<\/h2>/);
  expect(html).toContain("Tasks you check off in your Inbox show up here.");
  expect(html).toMatch(/<a [^>]*href="\/inbox"[^>]*>Go to your Inbox<\/a>/);
  expect(html).not.toContain('aria-label="Pages"');
  expect(html).not.toContain("Completed tasks stay here.");
  expect(html).not.toContain('data-slot="completed-task-list"');
});

test("1,200 done tasks show 999+ in both page summaries", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await addDoneTasks(ownerId, doneTasks(1200));
  const first = await (await getDone(cookie)).text();
  expect(first).toContain("Newest 20 of 999+");
  expect(rowCount(first)).toBe(20);

  const { nextCursor } = await storeFor(ownerId).listDone({
    cursor: null,
    limit: 20,
  });
  if (nextCursor === null) throw new Error("There is no next page.");
  const second = await (await getDone(cookie, cursorQuery(nextCursor))).text();
  expect(second).toContain("Older tasks · 999+ in all");
});

test("the page behind the newest task's cursor has the rest and a way back", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const tasks = doneTasks(3);
  await addDoneTasks(ownerId, tasks);
  const [newest] = tasks;
  if (newest === undefined) throw new Error("No tasks.");
  const cursor = encodeCursor({
    timestamp: newest.completedAt,
    id: newest.id,
  });
  const response = await getDone(cookie, cursorQuery(cursor));
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(rowCount(html)).toBe(2);
  expect(html).toContain("Older tasks · 3 in all");
  expect(html).toContain(">Newest<");
  expect(hasOlderLink(html)).toBe(false);
});

test("a first page with more behind it links to Older with the cursor", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await addDoneTasks(ownerId, doneTasks(25));
  const { nextCursor } = await storeFor(ownerId).listDone({
    cursor: null,
    limit: 20,
  });
  if (nextCursor === null) throw new Error("There is no next page.");
  const html = await (await getDone(cookie)).text();
  expect(html).toContain("Newest 20 of 25");
  expect(html).toContain(
    `href="/inbox/done?cursor=${encodeURIComponent(nextCursor)}"`,
  );
});

test("a cursor past the oldest task goes back to the first page", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const tasks = doneTasks(3);
  await addDoneTasks(ownerId, tasks);
  const oldest = tasks.at(-1);
  if (oldest === undefined) throw new Error("No tasks.");
  const cursor = encodeCursor({
    timestamp: oldest.completedAt,
    id: oldest.id,
  });
  const response = await getDone(cookie, cursorQuery(cursor));
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe("/inbox/done");
});

test("a cursor that doesn't decode shows the first page", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await addDoneTasks(ownerId, doneTasks(25));
  const response = await getDone(cookie, "?cursor=garbage");
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(rowCount(html)).toBe(20);
  expect(html).toContain("Newest 20 of 25");
});

test("a task completed now sits under a Today heading with a time", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const store = storeFor(ownerId);
  const id = crypto.randomUUID();
  await store.captureToInbox(id, "Organize a meetup");
  await store.completeTask(id);
  const html = await (await getDone(cookie)).text();
  expect(html).toMatch(/<h2 id="done-group-0"[^>]*>Today<\/h2>/);
  expect(html).toMatch(/Completed at \d{1,2}:\d{2} (AM|PM)</);
  expect(html).toContain('aria-labelledby="done-group-0"');
  expect(html).toContain('aria-label="Completed"');
});

test("days are cut in the person's saved time zone", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec("UPDATE profile SET time_zone = 'Asia/Tokyo'");
  });
  // 16:00 UTC on Saturday March 1, 2025 is 1:00 AM on Sunday March 2 in Tokyo.
  await addDoneTasks(ownerId, [
    {
      id: crypto.randomUUID(),
      title: "After midnight in Tokyo",
      completedAt: Date.parse("2025-03-01T16:00:00Z"),
    },
  ]);
  const html = await (await getDone(cookie)).text();
  expect(html).toMatch(
    /<h2 id="done-group-0"[^>]*>Sunday, March 2, 2025<\/h2>/,
  );
  expect(html).toContain("Completed Mar 2, 2025 at 1:00 AM");
});

test("a title is escaped and rendered with dir auto", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await addDoneTasks(ownerId, [
    {
      id: crypto.randomUUID(),
      title: "<img src=x onerror=alert(1)>",
      completedAt: 5000,
    },
  ]);
  const html = await (await getDone(cookie)).text();
  expect(html).not.toContain("<img src=x");
  expect(html).toMatch(
    /<span dir="auto"[^>]*>&lt;img src=x onerror=alert\(1\)&gt;<\/span>/,
  );
});

test("one person's done tasks never reach another, whatever cursor they send", async () => {
  const alice = await createSignedInPerson({ displayName: "Alice" });
  const bob = await createSignedInPerson({ displayName: "Bob" });
  const aliceTasks = doneTasks(30, {
    prefix: "Alice secret",
    newestAt: 2_000_000,
  });
  const bobTasks = doneTasks(30, {
    prefix: "Bob private",
    newestAt: 1_000_000,
  });
  await addDoneTasks(alice.ownerId, aliceTasks);
  await addDoneTasks(bob.ownerId, bobTasks);

  const aliceHtml = await (await getDone(alice.cookie)).text();
  expect(aliceHtml).toContain("Alice secret 1<");
  expect(aliceHtml).not.toContain("Bob private");
  const bobHtml = await (await getDone(bob.cookie)).text();
  expect(bobHtml).not.toContain("Alice secret");
  expect(bobHtml).toContain("Bob private 1<");

  // Alice pages with her own cursor first, so a loader that remembered her would show it.
  const { nextCursor } = await storeFor(alice.ownerId).listDone({
    cursor: null,
    limit: 20,
  });
  if (nextCursor === null) throw new Error("There is no next page.");
  const aliceSecond = await getDone(alice.cookie, cursorQuery(nextCursor));
  expect(aliceSecond.status).toBe(200);
  const aliceSecondHtml = await aliceSecond.text();
  expect(aliceSecondHtml).toContain("Alice secret 21<");
  expect(aliceSecondHtml).not.toContain("Bob private");

  // The same cursor, sent by Bob: it is only a position, and Bob's data is all he reads.
  const foreign = await getDone(bob.cookie, cursorQuery(nextCursor));
  expect(foreign.status).toBe(200);
  const foreignHtml = await foreign.text();
  expect(foreignHtml).not.toContain("Alice secret");
  expect(foreignHtml).toContain("Bob private 1<");

  // A cursor carrying the id and time of one of Alice's tasks.
  const [aliceTask] = aliceTasks;
  if (aliceTask === undefined) throw new Error("No tasks.");
  const named = encodeCursor({
    timestamp: aliceTask.completedAt,
    id: aliceTask.id,
  });
  const namedResponse = await getDone(bob.cookie, cursorQuery(named));
  expect(namedResponse.status).toBe(200);
  const namedHtml = await namedResponse.text();
  expect(namedHtml).not.toContain("Alice secret");
  expect(rowCount(namedHtml)).toBe(20);
});

test("a tampered cursor reads only the caller's own tasks", async () => {
  const mine = await createSignedInPerson();
  const theirs = await createSignedInPerson();
  await addDoneTasks(mine.ownerId, doneTasks(25, { prefix: "Mine" }));
  await addDoneTasks(theirs.ownerId, doneTasks(25, { prefix: "Theirs" }));
  const [first] = doneTasks(1);
  if (first === undefined) throw new Error("No tasks.");
  const valid = encodeCursor({ timestamp: first.completedAt, id: first.id });
  const injected = btoa("1:' OR 1=1 --").replaceAll("=", "");
  const tampered = [
    `${valid.slice(0, -2)}AA`,
    `${valid}!`,
    valid.toUpperCase(),
    injected,
    "0",
  ];
  for (const cursor of tampered) {
    // The other person reads first, so a loader that remembered somebody would remember them.
    const theirResponse = await getDone(theirs.cookie, cursorQuery(cursor));
    expect(theirResponse.status).toBe(200);
    expect(await theirResponse.text()).toContain("Theirs");

    const response = await getDone(mine.cookie, cursorQuery(cursor));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).not.toContain("Theirs");
    expect(html).toContain("Mine");
  }
  const garbled = await (
    await getDone(mine.cookie, cursorQuery(injected))
  ).text();
  expect(rowCount(garbled)).toBe(20);
  expect(garbled).toContain("Newest 20 of 25");
});

test("an object with no profile is a 500 with a request id", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec("DELETE FROM profile");
  });
  const response = await getDone(cookie);
  expect(response.status).toBe(500);
  expect(await response.text()).toContain("req ");
});

test("a completed action is a row with an Original capture disclosure, and a plain task has none", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await addDoneTasks(ownerId, doneTasks(1, { prefix: "Plain" }));
  const captureId = crypto.randomUUID();
  await runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec(
      "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, 'Organize a meetup', 'inbox', 1, NULL, 1)",
      captureId,
    );
  });
  await storeFor(ownerId).clarifyCapture(captureId, "Email the venue");
  await storeFor(ownerId).completeNextAction(captureId);
  const html = await (await getDone(cookie)).text();
  expect(rowCount(html)).toBe(2);
  expect(html).toContain("Email the venue");
  expect(html.match(/<details/g)).toHaveLength(1);
  expect(html).toMatch(
    /<details[^>]*>\s*<summary[^>]*>Original capture<\/summary>\s*<p[^>]*dir="auto"[^>]*>Organize a meetup<\/p>/,
  );
});
