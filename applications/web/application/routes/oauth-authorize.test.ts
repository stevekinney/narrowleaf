import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import {
  authorizeUrl,
  codeFrom,
  createSecurePerson,
  openConsent,
  pkcePair,
  redirectUri,
  registerClient,
  secureOrigin,
  submitConsent,
  tokensFor,
} from "../../test-support/oauth-client.ts";

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

async function startConsent(
  options: { scope?: string; clientName?: string } = {},
) {
  const person = await createSecurePerson();
  const clientId = await registerClient(options.clientName);
  const { verifier, challenge } = await pkcePair();
  const url = authorizeUrl({
    clientId,
    challenge,
    ...(options.scope === undefined ? {} : { scope: options.scope }),
  });
  const consent = await openConsent(url, person.cookie);
  return { person, clientId, verifier, url, consent };
}

function queryOf(response: Response): URLSearchParams {
  return new URL(response.headers.get("Location") ?? "").searchParams;
}

test("signed out, a valid request goes to sign in and back, and nothing is stored", async () => {
  const clientId = await registerClient();
  const { challenge } = await pkcePair();
  const url = authorizeUrl({ clientId, challenge });
  const response = await exports.default.fetch(url, { redirect: "manual" });
  expect(response.status).toBe(302);
  const location = new URL(
    response.headers.get("Location") ?? "",
    secureOrigin,
  );
  expect(location.pathname).toBe("/sign-in");
  const returnPath = location.searchParams.get("return") ?? "";
  expect(returnPath.startsWith("/authorize?")).toBe(true);
  expect(returnPath).toBe(new URL(url).pathname + new URL(url).search);
  expect(response.headers.getSetCookie().join(";")).not.toContain(
    "mcp-consent",
  );
});

test("an unknown client is a plain error and never redirects to its address", async () => {
  const person = await createSecurePerson();
  const { challenge } = await pkcePair();
  const url = authorizeUrl({ clientId: "not-a-client", challenge });
  const response = await exports.default.fetch(url, {
    redirect: "manual",
    headers: { Cookie: person.cookie },
  });
  expect(response.status).toBe(400);
  expect(response.headers.get("Location")).toBeNull();
  expect(await response.text()).toContain("Can’t connect");
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
});

test("an unregistered redirect address is a plain error", async () => {
  const person = await createSecurePerson();
  const clientId = await registerClient();
  const { challenge } = await pkcePair();
  const url = authorizeUrl({ clientId, challenge }).replace(
    encodeURIComponent(redirectUri),
    encodeURIComponent("http://127.0.0.1:9/elsewhere"),
  );
  const response = await exports.default.fetch(url, {
    redirect: "manual",
    headers: { Cookie: person.cookie },
  });
  expect(response.status).toBe(400);
  expect(response.headers.get("Location")).toBeNull();
});

test("a scope that isn't supported goes back to the client as invalid_scope with its state", async () => {
  const person = await createSecurePerson();
  const clientId = await registerClient();
  const { challenge } = await pkcePair();
  const response = await exports.default.fetch(
    authorizeUrl({ clientId, challenge, scope: "mcp:delete", state: "abc" }),
    { redirect: "manual", headers: { Cookie: person.cookie } },
  );
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("Location") ?? "");
  expect(`${location.origin}${location.pathname}`).toBe(redirectUri);
  expect(location.searchParams.get("error")).toBe("invalid_scope");
  expect(location.searchParams.get("state")).toBe("abc");
  expect(location.searchParams.get("code")).toBeNull();
});

test("an empty scope is invalid_scope too", async () => {
  const person = await createSecurePerson();
  const clientId = await registerClient();
  const { challenge } = await pkcePair();
  const response = await exports.default.fetch(
    authorizeUrl({ clientId, challenge, scope: "" }),
    { redirect: "manual", headers: { Cookie: person.cookie } },
  );
  expect(queryOf(response).get("error")).toBe("invalid_scope");
});

test("the consent page names the client, lists the permissions and sets the binding cookie", async () => {
  const { consent } = await startConsent({ clientName: "Claude Code" });
  expect(consent.response.status).toBe(200);
  expect(consent.response.headers.get("Cache-Control")).toBe("no-store");
  const cookie = consent.response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-mcp-consent="));
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("SameSite=Lax");
  expect(cookie).toContain("Secure");
  expect(cookie).toContain("Path=/");
  expect(consent.html).toContain(
    "<title>Connect Claude Code · Narrowleaf</title>",
  );
  expect(consent.html.match(/<h1[ >]/g)).toHaveLength(1);
  expect(consent.html).toContain("Read your Inbox");
  expect(consent.html).toContain("Add items to your Inbox");
  expect(consent.html.match(/type="checkbox"/g)).toHaveLength(2);
  expect(consent.html.match(/checked=""/g)).toHaveLength(2);
  expect(consent.reference).not.toBeNull();
});

test("only the permissions the client asked for are offered", async () => {
  const { consent } = await startConsent({ scope: "mcp:read" });
  expect(consent.html).toContain("Read your Inbox");
  expect(consent.html).not.toContain("Add items to your Inbox");
});

test("Allow stores a grant with the chosen scopes and returns a code with the state", async () => {
  const { person, clientId, verifier, consent } = await startConsent();
  const response = await submitConsent(consent, {
    decision: "allow",
    scopes: ["mcp:read"],
  });
  expect(response.status).toBe(302);
  const query = queryOf(response);
  expect(query.get("state")).toBe("state-123");
  const [grant] = await storeFor(person.ownerId).listMcpGrants();
  expect(grant?.scopes).toEqual(["mcp:read"]);
  expect(grant?.clientName).toBe("Claude Code");
  const tokens = await tokensFor(clientId, codeFrom(response), verifier);
  expect(tokens.accessToken).not.toBe("");
});

test("Allow with nothing selected is a 422 that keeps the request and grants nothing", async () => {
  const { person, consent } = await startConsent();
  const response = await submitConsent(consent, {
    decision: "allow",
    scopes: [],
  });
  expect(response.status).toBe(422);
  const html = await response.text();
  expect(html).toContain("Select at least one permission.");
  expect(html).toContain('role="alert"');
  expect(html).toContain("Read your Inbox");
  expect(html.match(/checked=""/g) ?? []).toHaveLength(0);
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
  // The same screen can still be answered, and exactly the corrected selection is granted.
  const retry = await submitConsent(consent, {
    decision: "allow",
    scopes: ["mcp:capture"],
  });
  expect(retry.status).toBe(302);
  expect(queryOf(retry).get("code")).not.toBeNull();
  const grants = await storeFor(person.ownerId).listMcpGrants();
  expect(grants).toHaveLength(1);
  expect(grants[0]?.scopes).toEqual(["mcp:capture"]);
});

test("Allow with a scope the client didn't ask for is refused and grants nothing", async () => {
  const { person, consent } = await startConsent({ scope: "mcp:read" });
  const response = await submitConsent(consent, {
    decision: "allow",
    scopes: ["mcp:read", "mcp:capture"],
  });
  expect(response.status).toBe(422);
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
});

test("Deny sends access_denied with the state and no code, and grants nothing", async () => {
  const { person, consent } = await startConsent();
  const response = await submitConsent(consent, {
    decision: "deny",
    scopes: ["mcp:read"],
  });
  expect(response.status).toBe(302);
  const query = queryOf(response);
  expect(query.get("error")).toBe("access_denied");
  expect(query.get("state")).toBe("state-123");
  expect(query.get("code")).toBeNull();
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
});

test("a consent answers once: a second Allow is stale and a denied one cannot then be allowed", async () => {
  const { person, consent } = await startConsent();
  const first = await submitConsent(consent, {
    decision: "allow",
    scopes: ["mcp:read"],
  });
  expect(first.status).toBe(302);
  const second = await submitConsent(consent, {
    decision: "allow",
    scopes: ["mcp:read"],
  });
  expect(second.status).toBe(400);
  expect(await second.text()).toMatch(
    /<p role="alert"[^>]*>This connection request is no longer active\. Start again in your client\.<\/p>/,
  );
  expect(second.headers.get("Location")).toBeNull();
  expect(await storeFor(person.ownerId).listMcpGrants()).toHaveLength(1);

  const denied = await startConsent();
  await submitConsent(denied.consent, { decision: "deny", scopes: [] });
  const afterDeny = await submitConsent(denied.consent, {
    decision: "allow",
    scopes: ["mcp:read"],
  });
  expect(afterDeny.status).toBe(400);
  expect(await storeFor(denied.person.ownerId).listMcpGrants()).toEqual([]);
});

test("without the browser binding cookie the reference is stale", async () => {
  const { person, consent } = await startConsent();
  const response = await submitConsent(
    { cookie: person.cookie, reference: consent.reference },
    { decision: "allow", scopes: ["mcp:read"] },
  );
  expect(response.status).toBe(400);
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
});

test("a different browser's binding cookie does not answer the request", async () => {
  const { person, consent } = await startConsent();
  const response = await submitConsent(
    {
      cookie: `${person.cookie}; __Host-mcp-consent=${crypto.randomUUID()}`,
      reference: consent.reference,
    },
    { decision: "allow", scopes: ["mcp:read"] },
  );
  expect(response.status).toBe(400);
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
});

test("another person with a valid session and cookie cannot answer someone else's reference", async () => {
  const first = await startConsent();
  const stranger = await createSecurePerson();
  const response = await submitConsent(
    {
      cookie: `${stranger.cookie}; ${first.consent.cookie.split("; ").at(-1) ?? ""}`,
      reference: first.consent.reference,
    },
    { decision: "allow", scopes: ["mcp:read"] },
  );
  expect(response.status).toBe(400);
  expect(await storeFor(stranger.ownerId).listMcpGrants()).toEqual([]);
  expect(await storeFor(first.person.ownerId).listMcpGrants()).toEqual([]);
});

test("a reference that isn't a UUID is stale", async () => {
  const { consent } = await startConsent();
  const response = await submitConsent(
    consent,
    {
      decision: "allow",
      scopes: ["mcp:read"],
    },
    { reference: "not-a-uuid" },
  );
  expect(response.status).toBe(400);
});

test("a foreign Origin on the consent POST is a 403 and grants nothing", async () => {
  const { person, consent } = await startConsent();
  const response = await submitConsent(
    consent,
    { decision: "allow", scopes: ["mcp:read"] },
    { origin: "https://evil.example" },
  );
  expect(response.status).toBe(403);
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
});

test("two approvals for the same client are separate grants", async () => {
  const person = await createSecurePerson();
  const clientId = await registerClient();
  for (const scope of ["mcp:read", "mcp:capture"]) {
    const { challenge } = await pkcePair();
    const consent = await openConsent(
      authorizeUrl({ clientId, challenge }),
      person.cookie,
    );
    await submitConsent(consent, { decision: "allow", scopes: [scope] });
  }
  const grants = await storeFor(person.ownerId).listMcpGrants();
  expect(grants).toHaveLength(2);
  expect(new Set(grants.map((grant) => grant.id)).size).toBe(2);
});

function pendingCount(ownerId: string): Promise<number> {
  return runInDurableObject(
    storeFor(ownerId),
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>(
          "SELECT count(*) AS total FROM mcp_pending_consents",
        )
        .one().total,
  );
}

test("Deny works with both permissions cleared: access_denied, no code, no grant, and the reference is used up", async () => {
  const { person, consent } = await startConsent();
  expect(await pendingCount(person.ownerId)).toBe(1);
  const response = await submitConsent(consent, {
    decision: "deny",
    scopes: [],
  });
  expect(response.status).toBe(302);
  const query = queryOf(response);
  expect(query.get("error")).toBe("access_denied");
  expect(query.get("state")).toBe("state-123");
  expect(query.get("code")).toBeNull();
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
  expect(await pendingCount(person.ownerId)).toBe(0);
  const again = await submitConsent(consent, {
    decision: "allow",
    scopes: ["mcp:read"],
  });
  expect(again.status).toBe(400);
  expect(again.headers.get("Location")).toBeNull();
});

test("an expired reference shows the no-longer-active message and issues no code or grant", async () => {
  const { person, consent } = await startConsent();
  await runInDurableObject(storeFor(person.ownerId), (_instance, state) => {
    state.storage.sql.exec(
      "UPDATE mcp_pending_consents SET expires_at = ?",
      Date.now() - 1000,
    );
  });
  for (const decision of ["allow", "deny"] as const) {
    const response = await submitConsent(consent, {
      decision,
      scopes: ["mcp:read"],
    });
    expect(response.status).toBe(400);
    expect(response.headers.get("Location")).toBeNull();
    const html = await response.text();
    expect(html).toContain(
      "This connection request is no longer active. Start again in your client.",
    );
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("code=");
  }
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
});
