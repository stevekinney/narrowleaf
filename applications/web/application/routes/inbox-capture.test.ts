import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

const origin = "http://example.com";

type Options = { cookie?: string; origin?: string | null };

function post(path: string, fields: Record<string, string>, options: Options) {
  const headers = new Headers({
    "Content-Type": "application/x-www-form-urlencoded",
  });
  if (options.cookie !== undefined) headers.set("Cookie", options.cookie);
  const sentOrigin = options.origin === undefined ? origin : options.origin;
  if (sentOrigin !== null) headers.set("Origin", sentOrigin);
  return exports.default.fetch(`${origin}${path}`, {
    method: "POST",
    redirect: "manual",
    headers,
    body: new URLSearchParams(fields),
  });
}

function capture(
  path: string,
  fields: { id?: string; title: string },
  options: Options,
) {
  return post(
    path,
    { intent: "capture", id: crypto.randomUUID(), ...fields },
    options,
  );
}

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

function readTitles(ownerId: string): Promise<string[]> {
  return runInDurableObject(storeFor(ownerId), (_instance, state) =>
    state.storage.sql
      .exec<{ title: string }>("SELECT title FROM tasks")
      .toArray()
      .map((row) => row.title),
  );
}

function fillWriteLimit(ownerId: string): Promise<void> {
  return runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec(
      "INSERT OR REPLACE INTO write_limit (id, window_started_at, count) VALUES (1, ?, 120)",
      Date.now(),
    );
  });
}

/** React escapes the apostrophe in `Couldn't`, `What's` and the like. */
async function htmlOf(response: Response): Promise<string> {
  return (await response.text()).replaceAll("&#x27;", "'");
}

/** The text of the field's error paragraph, so a match can't come from the page's serialized data. */
function errorParagraph(html: string): string | null {
  const match = /<p id="capture-error"[^>]*>(.*?)<\/p>/s.exec(html);
  return match?.[1] ?? null;
}

test("a document POST captures, redirects to the Inbox, and repeats without duplicating", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = crypto.randomUUID();
  const first = await capture(
    "/inbox",
    { id, title: "Organize a meetup" },
    { cookie },
  );
  expect(first.status).toBe(303);
  expect(first.headers.get("Location")).toBe("/inbox");
  expect(await readTitles(ownerId)).toEqual(["Organize a meetup"]);

  const version = await storeFor(ownerId).getVersion();
  const second = await capture(
    "/inbox",
    { id, title: "Organize a meetup" },
    { cookie },
  );
  expect(second.status).toBe(303);
  expect(await readTitles(ownerId)).toEqual(["Organize a meetup"]);
  expect(await storeFor(ownerId).getVersion()).toBe(version);
});

test("a document POST with only spaces is a 422 that keeps the field and focuses it", async () => {
  const { cookie } = await createSignedInPerson();
  const response = await capture("/inbox", { title: "   " }, { cookie });
  expect(response.status).toBe(422);
  const html = await htmlOf(response);
  expect(errorParagraph(html)).toBe("Enter something to capture.");
  expect(html).toContain('aria-invalid="true"');
  expect(html).toContain("autofocus");
});

test("a document POST over 500 characters is a 422 with the counter and the typed text", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const title = "a".repeat(501);
  const response = await capture("/inbox", { title }, { cookie });
  expect(response.status).toBe(422);
  const html = await htmlOf(response);
  expect(errorParagraph(html)).toBe(
    "Keep it under 500 characters. You can add detail when you clarify it.",
  );
  expect(html).toContain("501 / 500");
  expect(html).toContain(`value="${title}"`);
  expect(await readTitles(ownerId)).toEqual([]);
});

test("a document POST with a bad id shows the failed-save copy, and isn't the person's fault", async () => {
  const { cookie } = await createSignedInPerson();
  const response = await capture(
    "/inbox",
    { id: "not-a-uuid", title: "Renew passport" },
    { cookie },
  );
  expect(response.status).toBe(422);
  const html = await htmlOf(response);
  expect(errorParagraph(html)).toBe(
    "Couldn't save that. Your text is still here, so try again.",
  );
  expect(html).not.toContain('aria-invalid="true"');
  expect(html).toContain('value="Renew passport"');
});

test("a document POST at the write limit is a 429", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await fillWriteLimit(ownerId);
  const response = await capture(
    "/inbox",
    { title: "One too many" },
    { cookie },
  );
  // The probe found no `Retry-After` on the document response: React Router keeps a thrown
  // `data()`'s status but not its headers here. The status is the contract.
  expect(response.status).toBe(429);
  expect(await readTitles(ownerId)).toEqual([]);
});

test("a data POST answers 200, 422, 429 and 422 for an unknown intent, each with X-Remix-Response", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const valid = await capture(
    "/inbox.data",
    { title: "Organize a meetup" },
    { cookie },
  );
  expect(valid.status).toBe(200);
  expect(valid.headers.get("X-Remix-Response")).not.toBeNull();
  expect(await readTitles(ownerId)).toEqual(["Organize a meetup"]);

  const empty = await capture("/inbox.data", { title: "" }, { cookie });
  expect(empty.status).toBe(422);
  expect(empty.headers.get("X-Remix-Response")).not.toBeNull();

  const unknown = await post("/inbox.data", { intent: "unknown" }, { cookie });
  expect(unknown.status).toBe(422);
  expect(unknown.headers.get("X-Remix-Response")).not.toBeNull();

  await fillWriteLimit(ownerId);
  const limited = await capture(
    "/inbox.data",
    { title: "Too many" },
    { cookie },
  );
  expect(limited.status).toBe(429);
  expect(limited.headers.get("X-Remix-Response")).not.toBeNull();
  // The probe found the status forwarded but not `Retry-After`, so only the status is asserted.
});

test("without a session a data POST is a 401 and a document POST goes to sign in", async () => {
  const data = await capture("/inbox.data", { title: "Hello" }, {});
  expect(data.status).toBe(401);
  expect(data.headers.get("X-Remix-Response")).not.toBeNull();

  const document = await capture("/inbox", { title: "Hello" }, {});
  expect(document.status).toBe(302);
  expect(document.headers.get("Location")).toMatch(/^\/sign-in/);
});

test("a POST with no Origin header is a 403", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const response = await capture(
    "/inbox",
    { title: "Hello" },
    { cookie, origin: null },
  );
  expect(response.status).toBe(403);
  expect(await readTitles(ownerId)).toEqual([]);
});

test("a second person capturing the same task id makes their own task", async () => {
  const first = await createSignedInPerson();
  const second = await createSignedInPerson();
  const id = crypto.randomUUID();
  await capture(
    "/inbox",
    { id, title: "Alex's task" },
    { cookie: first.cookie },
  );
  const firstVersion = await storeFor(first.ownerId).getVersion();

  const response = await capture(
    "/inbox",
    { id, title: "Sam's task" },
    { cookie: second.cookie },
  );
  expect(response.status).toBe(303);
  expect(await readTitles(second.ownerId)).toEqual(["Sam's task"]);
  expect(await readTitles(first.ownerId)).toEqual(["Alex's task"]);
  expect(await storeFor(first.ownerId).getVersion()).toBe(firstVersion);
});
