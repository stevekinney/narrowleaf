import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { encodeCursor } from "@narrowleaf/domain/cursor";
import { expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

const origin = "http://example.com";

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

/** A capture and its action, made through the store the way Clarify makes them. */
async function addAction(
  ownerId: string,
  { capture, title }: { capture: string; title: string },
): Promise<string> {
  const id = crypto.randomUUID();
  await runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec(
      "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, 'inbox', ?, NULL, 1)",
      id,
      capture,
      Date.now(),
    );
  });
  await storeFor(ownerId).clarifyCapture(id, title);
  return id;
}

function actionRows(ownerId: string) {
  return runInDurableObject(storeFor(ownerId), (_instance, state) =>
    state.storage.sql
      .exec<{
        id: string;
        completed_at: number | null;
      }>("SELECT id, completed_at FROM next_actions")
      .toArray(),
  );
}

function get(path: string, cookie?: string) {
  return exports.default.fetch(`${origin}${path}`, {
    redirect: "manual",
    headers: cookie === undefined ? {} : { Cookie: cookie },
  });
}

function complete(path: string, ids: string[], cookie: string) {
  return exports.default.fetch(`${origin}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: origin,
      Cookie: cookie,
    },
    body: new URLSearchParams([
      ["intent", "complete"],
      ...ids.map((id): [string, string] => ["id", id]),
    ]),
  });
}

test("signed out, Focus goes to sign in and back", async () => {
  const response = await get("/focus");
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe("/sign-in?return=%2Ffocus");
});

test("with no next actions Focus is the labeled empty state, with a link to the Inbox", async () => {
  const { cookie } = await createSignedInPerson();
  const response = await get("/focus", cookie);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain("<title>Focus · Narrowleaf</title>");
  expect(html).toMatch(/<h1[^>]*id="focus-heading"[^>]*>Focus</);
  expect(html).toMatch(/<h1[^>]*tabindex="-1"[^>]*>Focus</);
  expect(html).toMatch(/<h2[^>]*>No next actions<\/h2>/);
  expect(html).toMatch(/<a [^>]*href="\/inbox"[^>]*>Go to your Inbox<\/a>/);
  expect(html).not.toContain('aria-label="Next actions"');
  expect(html).not.toContain('aria-label="Pages"');
});

test("Focus lists the authored wording, newest first, and never the capture", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  await addAction(ownerId, { capture: "Older capture", title: "Older action" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await addAction(ownerId, { capture: "Newer capture", title: "Newer action" });
  const html = await (await get("/focus", cookie)).text();
  expect(html.indexOf("Newer action")).toBeGreaterThan(-1);
  expect(html.indexOf("Newer action")).toBeLessThan(
    html.indexOf("Older action"),
  );
  expect(html).not.toContain("Newer capture");
  expect(html).toContain("Added ");
  expect(html).toMatch(/<a [^>]*aria-current="page"[^>]*>Focus<\/a>/);
});

test("a document POST completes the action, goes back to Focus, and leaves the capture alone", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = await addAction(ownerId, {
    capture: "Organize a meetup",
    title: "Email the venue",
  });
  const version = await storeFor(ownerId).getVersion();
  const response = await complete(
    "/focus?cursor=x",
    [id, "not-a-uuid"],
    cookie,
  );
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("/focus?cursor=x");
  expect((await actionRows(ownerId))[0]?.completed_at).not.toBeNull();
  expect(await storeFor(ownerId).getVersion()).toBe(version + 1);
  const again = await complete("/focus", [id], cookie);
  expect(again.headers.get("Location")).toBe("/focus");
  expect(await storeFor(ownerId).getVersion()).toBe(version + 1);
  expect(await (await get("/focus", cookie)).text()).toContain(
    "No next actions",
  );
});

test("a data POST answers ok once, and a task id that is not an action is a not-found 404", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = await addAction(ownerId, {
    capture: "A capture",
    title: "An action",
  });
  const ok = await complete("/focus.data", [id], cookie);
  expect(ok.status).toBe(200);
  expect(await ok.text()).toContain("alreadyDone");
  const missing = await complete("/focus.data", [crypto.randomUUID()], cookie);
  expect(missing.status).toBe(404);
  expect(await missing.text()).toContain("not-found");
});

test("the linked capture's id is skipped by the Inbox and completes the action only through Focus", async () => {
  const { cookie, ownerId } = await createSignedInPerson();
  const id = await addAction(ownerId, {
    capture: "A capture",
    title: "An action",
  });
  const viaInbox = await complete("/inbox", [id], cookie);
  expect(viaInbox.status).toBe(303);
  expect((await actionRows(ownerId))[0]?.completed_at).toBeNull();
  const viaInboxData = await complete("/inbox.data", [id], cookie);
  expect(viaInboxData.status).toBe(404);
  expect(await viaInboxData.text()).toContain("not-found");
  expect((await actionRows(ownerId))[0]?.completed_at).toBeNull();
  await complete("/focus", [id], cookie);
  expect((await actionRows(ownerId))[0]?.completed_at).not.toBeNull();
});

test("another person's action id is skipped as a document and a 404 as data, and nothing changes", async () => {
  const alex = await createSignedInPerson();
  const sam = await createSignedInPerson();
  const id = await addAction(alex.ownerId, {
    capture: "Capture",
    title: "Action",
  });
  const asDocument = await complete("/focus", [id], sam.cookie);
  expect(asDocument.status).toBe(303);
  expect(asDocument.headers.get("Location")).toBe("/focus");
  const asData = await complete("/focus.data", [id], sam.cookie);
  expect(asData.status).toBe(404);
  expect((await actionRows(alex.ownerId))[0]?.completed_at).toBeNull();
  expect(await actionRows(sam.ownerId)).toEqual([]);
});

test("an unknown intent is a 422, and a later page with nothing left goes back to Focus", async () => {
  const { cookie } = await createSignedInPerson();
  const unknown = await exports.default.fetch(`${origin}/focus.data`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: origin,
      Cookie: cookie,
    },
    body: new URLSearchParams({ intent: "unknown" }),
  });
  expect(unknown.status).toBe(422);
  const cursor = encodeCursor({ timestamp: 1, id: crypto.randomUUID() });
  const later = await get(
    `/focus?cursor=${encodeURIComponent(cursor)}`,
    cookie,
  );
  expect(later.status).toBe(302);
  expect(later.headers.get("Location")).toBe("/focus");
});
