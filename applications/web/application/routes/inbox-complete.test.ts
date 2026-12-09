import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

const origin = "http://example.com";

type Options = {
  cookie?: string;
  /** Extra headers, such as one that names another person. */
  headers?: Record<string, string>;
  /** Extra form fields, such as one that names another person. */
  fields?: [string, string][];
};

function post(path: string, fields: [string, string][], options: Options) {
  const headers = new Headers({
    "Content-Type": "application/x-www-form-urlencoded",
    Origin: origin,
    ...options.headers,
  });
  if (options.cookie !== undefined) headers.set("Cookie", options.cookie);
  return exports.default.fetch(`${origin}${path}`, {
    method: "POST",
    redirect: "manual",
    headers,
    body: new URLSearchParams([...fields, ...(options.fields ?? [])]),
  });
}

function complete(path: string, ids: string[], options: Options) {
  return post(
    path,
    [["intent", "complete"], ...ids.map((id): [string, string] => ["id", id])],
    options,
  );
}

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

function addTasks(ownerId: string, count: number): Promise<string[]> {
  return runInDurableObject(storeFor(ownerId), (_instance, state) => {
    const base = Date.now();
    return Array.from({ length: count }, (_unused, index) => {
      const id = crypto.randomUUID();
      state.storage.sql.exec(
        "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, 'inbox', ?, NULL, 1)",
        id,
        `Task ${String(index)}`,
        base - index,
      );
      return id;
    });
  });
}

function statuses(ownerId: string): Promise<Map<string, string>> {
  return runInDurableObject(
    storeFor(ownerId),
    (_instance, state) =>
      new Map(
        state.storage.sql
          .exec<{ id: string; status: string }>("SELECT id, status FROM tasks")
          .toArray()
          .map((row) => [row.id, row.status]),
      ),
  );
}

function fillWriteLimit(ownerId: string, count: number): Promise<void> {
  return runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec(
      "INSERT OR REPLACE INTO write_limit (id, window_started_at, count) VALUES (1, ?, ?)",
      Date.now(),
      count,
    );
  });
}

test("a document POST completes the tasks, skips a non-UUID and stays on its own page", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const [first, second, third] = await addTasks(ownerId, 3);
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error("The tasks weren't added.");
  }
  const version = await storeFor(ownerId).getVersion();

  const response = await complete(
    "/inbox?cursor=x",
    [first, "not-a-uuid", second],
    { cookie },
  );
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("/inbox?cursor=x");
  const found = await statuses(ownerId);
  expect(found.get(first)).toBe("done");
  expect(found.get(second)).toBe("done");
  expect(found.get(third)).toBe("inbox");
  expect(await storeFor(ownerId).getVersion()).toBe(version + 2);

  const plain = await complete("/inbox", [third], { cookie });
  expect(plain.headers.get("Location")).toBe("/inbox");
});

test("a document POST with no ids changes nothing, and 150 ids complete at most 100", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const [first] = await addTasks(ownerId, 1);
  const startVersion = await storeFor(ownerId).getVersion();
  const none = await complete("/inbox", [], { cookie });
  expect(none.status).toBe(303);
  expect(none.headers.get("Location")).toBe("/inbox");
  expect(await storeFor(ownerId).getVersion()).toBe(startVersion);
  expect([...(await statuses(ownerId)).values()]).toEqual(["inbox"]);
  expect((await statuses(ownerId)).get(first ?? "")).toBe("inbox");

  const ids = await addTasks(ownerId, 150);
  const version = await storeFor(ownerId).getVersion();
  const duplicated = [...ids, ...ids];
  // Writes are limited to 120 a minute, so stay under it: 100 is the cap being tested.
  const response = await complete("/inbox", duplicated, { cookie });
  expect(response.status).toBe(303);
  const found = await statuses(ownerId);
  const done = [...found.values()].filter((status) => status === "done");
  expect(done).toHaveLength(100);
  expect(found.get(ids[0] ?? "")).toBe("done");
  expect(found.get(ids[100] ?? "")).toBe("inbox");
  expect(await storeFor(ownerId).getVersion()).toBe(version + 100);
});

test("a document POST at the write limit is a 429, and stops partway when the limit is reached", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const ids = await addTasks(ownerId, 2);
  await fillWriteLimit(ownerId, 120);
  const full = await complete("/inbox", ids, { cookie });
  expect(full.status).toBe(429);
  expect([...(await statuses(ownerId)).values()]).toEqual(["inbox", "inbox"]);

  await fillWriteLimit(ownerId, 119);
  const partial = await complete("/inbox", ids, { cookie });
  expect(partial.status).toBe(429);
  const found = await statuses(ownerId);
  expect(found.get(ids[0] ?? "")).toBe("done");
  expect(found.get(ids[1] ?? "")).toBe("inbox");
});

test("a data request answers 200, 404, 422, 429 and 401", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const [id, other] = await addTasks(ownerId, 2);
  if (id === undefined || other === undefined) throw new Error("No tasks.");

  const ok = await complete("/inbox.data", [id], { cookie });
  expect(ok.status).toBe(200);
  expect(ok.headers.get("X-Remix-Response")).not.toBeNull();
  const again = await complete("/inbox.data", [id], { cookie });
  expect(again.status).toBe(200);

  const unknown = await complete("/inbox.data", [crypto.randomUUID()], {
    cookie,
  });
  expect(unknown.status).toBe(404);
  const none = await complete("/inbox.data", [], { cookie });
  expect(none.status).toBe(422);
  const repeated = await complete("/inbox.data", [other, other], { cookie });
  expect(repeated.status).toBe(422);
  expect((await statuses(ownerId)).get(other)).toBe("inbox");

  await fillWriteLimit(ownerId, 120);
  const limited = await complete("/inbox.data", [other], { cookie });
  expect(limited.status).toBe(429);
  // Probed: the header is on the `data()` object (see complete-tasks.test.ts) but React Router
  // doesn't forward it on a `.data` response, as for capture, so only the status is asserted here.
  expect((await statuses(ownerId)).get(other)).toBe("inbox");

  const signedOut = await complete("/inbox.data", [other], {});
  expect(signedOut.status).toBe(401);
  expect(signedOut.headers.get("X-Remix-Response")).not.toBeNull();
});

test("someone else's task id is a 404 for a fetcher and skipped for a form, and changes nothing", async () => {
  const owner = await createSignedInPerson();
  const stranger = await createSignedInPerson();
  const [id] = await addTasks(owner.ownerId, 1);
  if (id === undefined) throw new Error("No task.");
  const version = await storeFor(owner.ownerId).getVersion();

  const fetcher = await complete("/inbox.data", [id], {
    cookie: stranger.cookie,
  });
  expect(fetcher.status).toBe(404);
  const document = await complete("/inbox", [id], { cookie: stranger.cookie });
  expect(document.status).toBe(303);

  expect((await statuses(owner.ownerId)).get(id)).toBe("inbox");
  expect(await storeFor(owner.ownerId).getVersion()).toBe(version);
});

/** Ways a request could try to name another person's object. */
const namings = [
  {
    name: "a form field",
    path: "/inbox",
    options: (victim: string): Options => ({
      fields: [
        ["ownerId", victim],
        ["userId", victim],
      ],
    }),
  },
  {
    name: "a header",
    path: "/inbox",
    options: (victim: string): Options => ({
      headers: { "X-Owner-Id": victim, "Owner-Id": victim },
    }),
  },
  {
    name: "a query parameter",
    path: "/inbox",
    options: (): Options => ({}),
  },
];

for (const naming of namings) {
  for (const kind of ["document", "data"] as const) {
    test(`naming someone else in ${naming.name} on a ${kind} request completes my task and never touches theirs`, async () => {
      const me = await createSignedInPerson();
      const victim = await createSignedInPerson();
      const [mine] = await addTasks(me.ownerId, 1);
      const [theirs] = await addTasks(victim.ownerId, 1);
      if (mine === undefined || theirs === undefined)
        throw new Error("No task.");
      const victimVersion = await storeFor(victim.ownerId).getVersion();
      const query =
        naming.name === "a query parameter"
          ? `?ownerId=${victim.ownerId}&userId=${victim.ownerId}`
          : "";
      const path =
        kind === "data" ? `/inbox.data${query}` : `${naming.path}${query}`;

      const response = await complete(path, [mine], {
        cookie: me.cookie,
        ...naming.options(victim.ownerId),
      });
      expect(response.status).toBe(kind === "data" ? 200 : 303);
      expect((await statuses(me.ownerId)).get(mine)).toBe("done");
      expect((await statuses(victim.ownerId)).get(theirs)).toBe("inbox");
      expect(await storeFor(victim.ownerId).getVersion()).toBe(victimVersion);

      // Asking for their task while naming them is still a 404 or a skip.
      const reach = await complete(path, [theirs], {
        cookie: me.cookie,
        ...naming.options(victim.ownerId),
      });
      expect(reach.status).toBe(kind === "data" ? 404 : 303);
      expect((await statuses(victim.ownerId)).get(theirs)).toBe("inbox");
      expect(await storeFor(victim.ownerId).getVersion()).toBe(victimVersion);
    });
  }
}

test("a signed-out request is a 401 or a redirect and changes nothing", async () => {
  const person = await createSignedInPerson();
  const [id] = await addTasks(person.ownerId, 1);
  if (id === undefined) throw new Error("No task.");
  const version = await storeFor(person.ownerId).getVersion();
  const named: Options = { fields: [["ownerId", person.ownerId]] };

  const data = await complete("/inbox.data", [id], named);
  expect(data.status).toBe(401);
  const document = await complete("/inbox", [id], named);
  expect(document.status).toBe(302);
  expect(document.headers.get("Location")).toMatch(/^\/sign-in/);

  expect((await statuses(person.ownerId)).get(id)).toBe("inbox");
  expect(await storeFor(person.ownerId).getVersion()).toBe(version);
});
