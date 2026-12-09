import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import type { User } from "@narrowleaf/storage/user";
import { expect, test, vi } from "vitest";
import {
  createSignedInPerson,
  testContext,
} from "../../test-support/signed-in-person.ts";
import { clarifyTask } from "../library/clarify-task.ts";
import { ownerIdContext, userContext } from "../library/context.ts";

const origin = "http://example.com";

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

function addCapture(
  ownerId: string,
  title = "Organize a meetup",
): Promise<string> {
  const id = crypto.randomUUID();
  return runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec(
      "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, 'inbox', ?, NULL, 1)",
      id,
      title,
      Date.now(),
    );
    return id;
  });
}

function actionCount(ownerId: string): Promise<number> {
  return runInDurableObject(
    storeFor(ownerId),
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>("SELECT count(*) AS total FROM next_actions")
        .one().total,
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

function get(path: string, cookie?: string) {
  return exports.default.fetch(`${origin}${path}`, {
    redirect: "manual",
    headers: cookie === undefined ? {} : { Cookie: cookie },
  });
}

function post(path: string, title: string, cookie: string) {
  return exports.default.fetch(`${origin}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: origin,
      Cookie: cookie,
    },
    body: new URLSearchParams({ title }),
  });
}

test("signed out, Clarify goes to sign in and back", async () => {
  const response = await get(`/inbox/${crypto.randomUUID()}/clarify`);
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toMatch(/^\/sign-in\?return=/);
});

test("the page shows the original wording, a labeled blank field and the two buttons", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = await addCapture(ownerId);
  const response = await get(`/inbox/${id}/clarify`, cookie);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain("<title>Clarify · Narrowleaf</title>");
  expect(html).toMatch(/<h1[^>]*>Clarify<\/h1>/);
  expect(html).toMatch(/<h2[^>]*class="sr-only"[^>]*>Original wording<\/h2>/);
  expect(html).toContain("Organize a meetup");
  expect(html).toMatch(
    /<label[^>]*for="next-action"[^>]*>Next action<\/label>/,
  );
  expect(html).not.toMatch(/<input[^>]*id="next-action"[^>]*value="[^"]/);
  expect(html).toContain("Save next action");
  expect(html).toMatch(/<a [^>]*href="\/inbox"[^>]*>Cancel<\/a>/);
  expect(html).not.toContain("Original capture");
});

test("a missing, foreign, malformed, completed or already-linked capture is the 404 page", async () => {
  const alex = await createSignedInPerson();
  const sam = await createSignedInPerson();
  const alexs = await addCapture(alex.ownerId);
  const done = await addCapture(sam.ownerId);
  await storeFor(sam.ownerId).completeTask(done);
  const linked = await addCapture(sam.ownerId);
  await storeFor(sam.ownerId).clarifyCapture(linked, "Do it");
  for (const id of [crypto.randomUUID(), "not-a-uuid", alexs, done, linked]) {
    const response = await get(`/inbox/${id}/clarify`, sam.cookie);
    expect(response.status).toBe(404);
  }
});

test("a document POST saves the action and goes back to the Inbox, and the capture leaves it", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = await addCapture(ownerId);
  const response = await post(
    `/inbox/${id}/clarify`,
    "Email the venue about dates",
    cookie,
  );
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("/inbox");
  expect(await actionCount(ownerId)).toBe(1);
  const inbox = await (await get("/inbox", cookie)).text();
  expect(inbox).not.toContain("Organize a meetup");
  const repeat = await post(`/inbox/${id}/clarify`, "Another wording", cookie);
  expect(repeat.status).toBe(303);
  expect(await actionCount(ownerId)).toBe(1);
});

test("an empty or over-long title is a 422 that keeps the draft, as a document and as data", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = await addCapture(ownerId);
  const empty = await post(`/inbox/${id}/clarify`, "   ", cookie);
  expect(empty.status).toBe(422);
  const emptyHtml = await empty.text();
  expect(emptyHtml).toContain("Enter your next action.");
  expect(emptyHtml).toContain('aria-invalid="true"');
  const title = "a".repeat(501);
  const long = await post(`/inbox/${id}/clarify`, title, cookie);
  expect(long.status).toBe(422);
  const longHtml = await long.text();
  expect(longHtml).toContain("Keep it under 500 characters.");
  expect(longHtml).toContain(`value="${title}"`);
  const asData = await post(`/inbox/${id}/clarify.data`, title, cookie);
  expect(asData.status).toBe(422);
  expect(asData.headers.get("X-Remix-Response")).not.toBeNull();
  expect(await actionCount(ownerId)).toBe(0);
});

test("a fetcher POST for a missing capture is a not-found 404, and a document POST is the 404 page", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const missing = crypto.randomUUID();
  const asData = await post(
    `/inbox/${missing}/clarify.data`,
    "Anything",
    cookie,
  );
  expect(asData.status).toBe(404);
  expect(await asData.text()).toContain("not-found");
  const asDocument = await post(
    `/inbox/${missing}/clarify`,
    "Anything",
    cookie,
  );
  expect(asDocument.status).toBe(404);
  expect(await actionCount(ownerId)).toBe(0);
});

test("a document POST for a capture already completed goes back to the Inbox and writes nothing", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = await addCapture(ownerId);
  await storeFor(ownerId).completeTask(id);
  const document = await post(`/inbox/${id}/clarify`, "Too late", cookie);
  expect(document.status).toBe(303);
  expect(document.headers.get("Location")).toBe("/inbox");
  const data = await post(`/inbox/${id}/clarify.data`, "Too late", cookie);
  expect(data.status).toBe(404);
  expect(await actionCount(ownerId)).toBe(0);
});

test("a second person's id never reaches the first person's capture", async () => {
  const alex = await createSignedInPerson();
  const sam = await createSignedInPerson();
  const id = await addCapture(alex.ownerId);
  const asDocument = await post(`/inbox/${id}/clarify`, "Stolen", sam.cookie);
  expect(asDocument.status).toBe(404);
  const asData = await post(`/inbox/${id}/clarify.data`, "Stolen", sam.cookie);
  expect(asData.status).toBe(404);
  expect(await actionCount(alex.ownerId)).toBe(0);
  expect(await actionCount(sam.ownerId)).toBe(0);
});

type Mode = "document" | "data";

function clarifyRequest(mode: Mode, title: string): Request {
  const path = `/inbox/${crypto.randomUUID()}/clarify${mode === "data" ? ".data" : ""}`;
  return new Request(`${origin}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ title }),
  });
}

function contextWith(store: unknown, ownerId: string = crypto.randomUUID()) {
  const context = testContext();
  context.set(ownerIdContext, ownerId);
  context.set(userContext, store as DurableObjectStub<User>);
  return context;
}

async function runClarify(mode: Mode, store: unknown, title = "Keep me") {
  const request = clarifyRequest(mode, title);
  const form = await request.clone().formData();
  return clarifyTask({
    context: contextWith(store),
    request,
    form,
    sourceId: crypto.randomUUID(),
  });
}

async function thrownBy(operation: Promise<unknown>): Promise<unknown> {
  try {
    await operation;
  } catch (error) {
    return error;
  }
  throw new Error("It didn't throw.");
}

const overloaded = {
  clarifyCapture: () =>
    Promise.reject(
      Object.assign(new Error("busy"), { retryable: true, overloaded: true }),
    ),
};

for (const mode of ["document", "data"] as const) {
  test(`a temporary 503 re-renders the ${mode} form with the wording, the request and Retry-After`, async () => {
    const result = await runClarify(mode, overloaded, "Email the venue");
    expect(result).toMatchObject({
      init: { status: 503, headers: { "Retry-After": "5" } },
      data: {
        error: "unavailable",
        values: { title: "Email the venue" },
        retryAfterSeconds: 5,
      },
    });
    // The test context's request id is `test`, whose only hexadecimal digit is `e`.
    expect(result).toMatchObject({ data: { requestId: "req e" } });
  });

  test(`an unexpected failure on the ${mode} path is a 500 for the error page`, async () => {
    const broken = {
      clarifyCapture: () => Promise.reject(new Error("boom")),
    };
    const error = await thrownBy(runClarify(mode, broken));
    expect(error).toMatchObject({ init: { status: 500 } });
  });

  test(`the write limit re-renders the ${mode} form as a 429 with the wording and Retry-After`, async () => {
    const { ownerId } = await createSignedInPerson();
    const id = await addCapture(ownerId);
    await fillWriteLimit(ownerId);
    const request = clarifyRequest(mode, "Email the venue");
    const result = await clarifyTask({
      context: contextWith(storeFor(ownerId), ownerId),
      request,
      form: await request.clone().formData(),
      sourceId: id,
    });
    expect(result).toMatchObject({
      init: { status: 429 },
      data: { error: "rate-limited", values: { title: "Email the venue" } },
    });
    const headers = new Headers(
      (result as { init: { headers: HeadersInit } }).init.headers,
    );
    expect(Number(headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
    expect(await actionCount(ownerId)).toBe(0);
  });
}

/**
 * Makes the person's store fail `clarifyCapture` for as long as `run` takes, while everything
 * else (the session check, the loader) reaches the real object.
 */
async function whileClarifyFails(
  ownerId: string,
  failure: Error,
  run: () => Promise<void>,
): Promise<void> {
  const real = environment.OWNER_STORE.getByName.bind(environment.OWNER_STORE);
  const spy = vi
    .spyOn(environment.OWNER_STORE, "getByName")
    .mockImplementation((name, options) => {
      const stub = real(name, options);
      if (name !== ownerId) return stub;
      return new Proxy(stub, {
        get(target, property) {
          if (property === "clarifyCapture")
            return () => Promise.reject(failure);
          if (typeof property !== "string")
            return Reflect.get(target, property) as unknown;
          return (...values: unknown[]) =>
            (target as unknown as Record<string, (...v: unknown[]) => unknown>)[
              property
            ]?.(...values);
        },
      });
    });
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
}

test("a 503 on a document POST renders the form with the draft, the message and Try again, and the next submit saves", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = await addCapture(ownerId);
  const busy = Object.assign(new Error("busy"), {
    retryable: true,
    overloaded: true,
  });
  await whileClarifyFails(ownerId, busy, async () => {
    const response = await post(
      `/inbox/${id}/clarify`,
      "Email the venue about dates",
      cookie,
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain('value="Email the venue about dates"');
    expect(html).toContain("Couldn&#x27;t save your next action. Try again.");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Try again<\/button>/);
    expect(html).toContain('name="title"');
    expect(html).toContain("Organize a meetup");
  });
  expect(await actionCount(ownerId)).toBe(0);
  const second = await post(
    `/inbox/${id}/clarify`,
    "Email the venue about dates",
    cookie,
  );
  expect(second.status).toBe(303);
  expect(second.headers.get("Location")).toBe("/inbox");
  expect(await actionCount(ownerId)).toBe(1);
});

test("an unexpected failure on a document POST is the error page with its request id, not the retry form", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = await addCapture(ownerId);
  await whileClarifyFails(ownerId, new Error("boom"), async () => {
    const response = await post(`/inbox/${id}/clarify`, "Anything", cookie);
    expect(response.status).toBe(500);
    const html = await response.text();
    expect(html).toContain("Something went wrong on our side");
    expect(html).toMatch(/req [0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}/);
    expect(html).not.toContain("Save next action");
  });
  expect(await actionCount(ownerId)).toBe(0);
});
