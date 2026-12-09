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

function getProfile(cookie?: string, search = "") {
  return exports.default.fetch(`${origin}/profile${search}`, {
    redirect: "manual",
    headers: cookie === undefined ? {} : { Cookie: cookie },
  });
}

function remove(credentialId: string, options: Options, path = "/profile") {
  return post(path, { intent: "remove-passkey", credentialId }, options);
}

function rename(displayName: string, options: Options, path = "/profile") {
  return post(path, { intent: "rename", displayName }, options);
}

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

function directory() {
  return environment.DIRECTORY.getByName("directory");
}

async function credentialIdsOf(ownerId: string): Promise<string[]> {
  const listed = await storeFor(ownerId).listPasskeys();
  return listed.map((passkey) => passkey.credentialId);
}

/** React escapes the apostrophe in `That's`, `can't` and the like. */
async function htmlOf(response: Response): Promise<string> {
  return (await response.text()).replaceAll("&#x27;", "'");
}

/** The text inside the page's one status region. */
function statusText(html: string): string | null {
  const match = /<p role="status"[^>]*>(.*?)<\/p>/s.exec(html);
  return match?.[1]?.replaceAll(/<[^>]*>/g, "") ?? null;
}

test("signed out, Profile goes to sign in and back", async () => {
  const response = await getProfile();
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe("/sign-in?return=%2Fprofile");
});

test("shows the title, one heading and the person's passkeys oldest first", async () => {
  const { cookie } = await createSignedInPerson({ passkeys: 2 });
  const response = await getProfile(cookie);
  expect(response.status).toBe(200);
  const html = await htmlOf(response);
  expect(html).toContain("<title>Profile · Narrowleaf</title>");
  expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  expect(html.match(/aria-label="Remove passkey Passkey"/g)).toHaveLength(2);
  expect(html).toContain("Added just now · Not used yet");
  expect(html).not.toContain("This is your only passkey");
  expect(statusText(html)).toBe("");
});

test("with one passkey, Remove is disabled and the note says why", async () => {
  const { cookie } = await createSignedInPerson({ passkeys: 1 });
  const html = await htmlOf(await getProfile(cookie));
  expect(html).toContain(
    "This is your only passkey, so it can't be removed. Add another first.",
  );
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Remove<\/button>/);
});

test("a person with no passkeys sees no list and no note", async () => {
  const { cookie } = await createSignedInPerson();
  const html = await htmlOf(await getProfile(cookie));
  expect(html).not.toContain('aria-label="Your passkeys"');
  expect(html).not.toContain("This is your only passkey");
  expect(html).toContain('id="add-passkey"');
  expect(html).toMatch(
    /<noscript>.*<p id="add-passkey-note"[^>]*>Turn JavaScript on to add a passkey\.<\/p>.*<\/noscript>/,
  );
});

test("a long passkey name wraps and never pushes Remove off screen", async () => {
  const { cookie, ownerId } = await createSignedInPerson({ passkeys: 1 });
  const name = "Work laptop ".repeat(5).trim();
  expect(name.length).toBe(59);
  await runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec("UPDATE passkeys SET name = ?", `${name}!`);
  });
  const html = await htmlOf(await getProfile(cookie));
  // The name's own element wraps, and the block that holds it can shrink below its content.
  expect(html).toMatch(
    new RegExp(
      `<div class="[^"]*\\bmin-w-0\\b[^"]*"><span dir="auto" class="[^"]*\\bbreak-words\\b[^"]*">${name}!</span>`,
    ),
  );
});

test("the status line says what a redirect asked for, and nothing for an unknown code", async () => {
  const { cookie } = await createSignedInPerson({ passkeys: 1 });
  const saved = await htmlOf(await getProfile(cookie, "?status=name-saved"));
  expect(statusText(saved)).toBe("Name saved.");
  expect(saved).toContain("size-4 text-success");

  const named = await htmlOf(
    await getProfile(cookie, "?status=passkey-removed&removed=YubiKey"),
  );
  expect(statusText(named)).toBe("Removed passkey “YubiKey”.");

  const unnamed = await htmlOf(
    await getProfile(cookie, "?status=passkey-removed"),
  );
  expect(statusText(unnamed)).toBe("Removed passkey “Passkey”.");

  const kept = await htmlOf(await getProfile(cookie, "?status=passkey-kept"));
  expect(statusText(kept)).toBe("That's your only passkey, so it stays.");
  expect(kept).not.toContain("size-4 text-success");

  const unknown = await htmlOf(await getProfile(cookie, "?status=anything"));
  expect(statusText(unknown)).toBe("");
});

test("removing the only passkey is refused with passkey-kept", async () => {
  const { cookie, ownerId, passkeyIds } = await createSignedInPerson({
    passkeys: 1,
  });
  const response = await remove(passkeyIds[0] ?? "", { cookie });
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("/profile?status=passkey-kept");
  expect(await credentialIdsOf(ownerId)).toEqual(passkeyIds);
  expect(await directory().findUser("passkey", passkeyIds[0] ?? "")).toBe(
    ownerId,
  );
});

test("removing one of two passkeys unlinks it and keeps the other", async () => {
  const { cookie, ownerId, passkeyIds } = await createSignedInPerson({
    passkeys: 2,
  });
  const [first = "", second = ""] = passkeyIds;
  const response = await remove(first, { cookie });
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe(
    "/profile?status=passkey-removed&removed=Passkey",
  );
  expect(await credentialIdsOf(ownerId)).toEqual([second]);
  expect(await directory().findUser("passkey", first)).toBeNull();
  expect(await directory().findUser("passkey", second)).toBe(ownerId);
});

test("a retry after the passkey is gone is still a success and leaves the Directory as it was", async () => {
  const { cookie, ownerId, passkeyIds } = await createSignedInPerson({
    passkeys: 2,
  });
  const [first = "", second = ""] = passkeyIds;
  await remove(first, { cookie });
  const retry = await remove(first, { cookie });
  expect(retry.status).toBe(303);
  expect(retry.headers.get("Location")).toBe("/profile?status=passkey-removed");
  expect(await credentialIdsOf(ownerId)).toEqual([second]);
  expect(await directory().findUser("passkey", first)).toBeNull();
  expect(await directory().findUser("passkey", second)).toBe(ownerId);
});

test("a retry whose first request never unlinked still unlinks", async () => {
  const { cookie, ownerId, passkeyIds } = await createSignedInPerson({
    passkeys: 2,
  });
  const [first = ""] = passkeyIds;
  // The store removed it and the request died before the Directory call.
  await storeFor(ownerId).removePasskey(first);
  expect(await directory().findUser("passkey", first)).toBe(ownerId);
  const retry = await remove(first, { cookie });
  expect(retry.status).toBe(303);
  expect(await directory().findUser("passkey", first)).toBeNull();
});

test("another person's credential id changes nothing for either person", async () => {
  const alex = await createSignedInPerson({ passkeys: 2 });
  const blair = await createSignedInPerson({ passkeys: 1 });
  const blairsPasskey = blair.passkeyIds[0] ?? "";
  const response = await remove(blairsPasskey, { cookie: alex.cookie });
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe(
    "/profile?status=passkey-removed",
  );
  expect(await credentialIdsOf(alex.ownerId)).toEqual(alex.passkeyIds);
  expect(await credentialIdsOf(blair.ownerId)).toEqual(blair.passkeyIds);
  expect(await directory().findUser("passkey", blairsPasskey)).toBe(
    blair.ownerId,
  );
});

test("renaming saves the normalized name, redirects, and the header shows it", async () => {
  const { cookie, ownerId } = await createSignedInPerson({
    displayName: "Alex",
  });
  const response = await rename("  Alexandra  ", { cookie });
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("/profile?status=name-saved");
  expect((await storeFor(ownerId).getProfile())?.displayName).toBe("Alexandra");
  const html = await htmlOf(await getProfile(cookie, "?status=name-saved"));
  expect(html).toContain('aria-label="Account menu for Alexandra"');
  expect(html).toContain('value="Alexandra"');
});

test("a document rename with an empty name is a 422 that keeps the field and focuses it", async () => {
  const { cookie, ownerId } = await createSignedInPerson({
    displayName: "Alex",
  });
  const response = await rename("   ", { cookie });
  expect(response.status).toBe(422);
  const html = await htmlOf(response);
  expect(html).toMatch(/<p id="name-error"[^>]*>Enter a display name\.<\/p>/);
  expect(html).toContain('aria-invalid="true"');
  expect(html).toContain('aria-describedby="name-error name-help"');
  expect(html).toContain("autofocus");
  expect(html).toContain('value="   "');
  expect((await storeFor(ownerId).getProfile())?.displayName).toBe("Alex");
});

test("a document rename over 80 characters keeps the typed text", async () => {
  const { cookie } = await createSignedInPerson();
  const name = "a".repeat(81);
  const response = await rename(name, { cookie });
  expect(response.status).toBe(422);
  const html = await htmlOf(response);
  expect(html).toMatch(
    /<p id="name-error"[^>]*>Keep it under 80 characters\.<\/p>/,
  );
  expect(html).toContain(`value="${name}"`);
});

test("a data rename with an empty name answers 422 with the Remix header", async () => {
  const { cookie } = await createSignedInPerson();
  const refused = await rename("", { cookie }, "/profile.data");
  expect(refused.status).toBe(422);
  expect(refused.headers.get("X-Remix-Response")).not.toBeNull();
  expect(await refused.text()).toContain("Enter a display name.");
});

test("a missing or unknown intent, or a removal with no credential id, is a 422", async () => {
  const { cookie, ownerId } = await createSignedInPerson({ passkeys: 2 });
  for (const path of ["/profile", "/profile.data"]) {
    const none = await post(path, {}, { cookie });
    expect(none.status).toBe(422);
    const unknown = await post(path, { intent: "delete" }, { cookie });
    expect(unknown.status).toBe(422);
    const noCredential = await post(
      path,
      { intent: "remove-passkey" },
      { cookie },
    );
    expect(noCredential.status).toBe(422);
    if (path === "/profile.data") {
      // A data request's body is the action's `{ error: "invalid" }`.
      for (const response of [none, unknown, noCredential]) {
        const body = await response.text();
        expect(body).toContain("error");
        expect(body).toContain("invalid");
        expect(body).not.toContain("fieldErrors");
      }
    }
  }
  expect(await storeFor(ownerId).listPasskeys()).toHaveLength(2);
});

test("a POST with a foreign Origin is a 403 and changes nothing", async () => {
  const { cookie, ownerId, passkeyIds } = await createSignedInPerson({
    passkeys: 2,
    displayName: "Alex",
  });
  const foreign = { cookie, origin: "http://evil.example" };
  expect((await remove(passkeyIds[0] ?? "", foreign)).status).toBe(403);
  expect((await rename("Mallory", foreign)).status).toBe(403);
  expect((await post("/profile", {}, { cookie, origin: null })).status).toBe(
    403,
  );
  expect(await credentialIdsOf(ownerId)).toEqual(passkeyIds);
  expect((await storeFor(ownerId).getProfile())?.displayName).toBe("Alex");
});

test("a signed-out POST goes to sign in", async () => {
  const document = await rename("Alex", {});
  expect(document.status).toBe(302);
  expect(document.headers.get("Location")).toMatch(/^\/sign-in/);
});
