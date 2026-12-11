import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";
import {
  fakeProvider,
  runConsentRoute,
} from "../../test-support/consent-route.ts";
import {
  authorizeUrl,
  codeFrom,
  createSecurePerson,
  openConsent,
  pkcePair,
  registerClient,
  secureOrigin,
  submitConsent,
} from "../../test-support/oauth-client.ts";
import { addSession } from "../../test-support/signed-in-person.ts";
import {
  hashBindingSecret,
  newBindingSecret,
} from "../library/mcp/consent-binding.ts";

// A pending consent is bound to the browser (the consent cookie) and, when the person has a verified
// session, to that session too (documentation/decisions/0044-*.md).

const staleMessage =
  "This connection request is no longer active. Start again in your client.";

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

async function consentInSession() {
  const person = await createSecurePerson();
  const clientId = await registerClient();
  const { challenge } = await pkcePair();
  const url = authorizeUrl({ clientId, challenge });
  const consent = await openConsent(url, person.cookie);
  const binding = consent.cookie.split("; ").at(-1) ?? "";
  return { person, consent, binding, url };
}

test("a consent made in one session can't be allowed or denied from another session of the same person", async () => {
  const { person, consent, binding } = await consentInSession();
  const other = await addSession(person.ownerId, secureOrigin);
  const fromOther = { cookie: `${other.cookie}; ${binding}` };
  const reference = consent.reference;

  for (const decision of ["allow", "deny"] as const) {
    const response = await submitConsent(
      { ...fromOther, reference },
      { decision, scopes: ["mcp:read"] },
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("Location")).toBeNull();
    expect(await response.text()).toContain(staleMessage);
  }
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);

  // Neither refusal used the consent up: the session that made it still answers it.
  const allowed = await submitConsent(consent, {
    decision: "allow",
    scopes: ["mcp:read"],
  });
  expect(allowed.status).toBe(302);
  expect(codeFrom(allowed)).not.toBe("");
  expect(await storeFor(person.ownerId).listMcpGrants()).toHaveLength(1);
});

test("the session that made a consent can deny it", async () => {
  const { person, consent } = await consentInSession();
  const response = await submitConsent(consent, {
    decision: "deny",
    scopes: [],
  });
  expect(response.status).toBe(302);
  expect(
    new URL(response.headers.get("Location") ?? "").searchParams.get("error"),
  ).toBe("access_denied");
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
});

/** A pending consent stored under `bindingHash`, and the POST that answers it with this cookie secret. */
async function storedConsent(options: {
  ownerId: string;
  creatorSessionId: string | null;
  secret: string;
}) {
  const clientId = await registerClient();
  const { challenge } = await pkcePair();
  const url = new URL(authorizeUrl({ clientId, challenge }));
  const bindingHash = await hashBindingSecret(
    options.secret,
    options.creatorSessionId,
  );
  if (bindingHash === null) throw new Error("The secret was refused.");
  const pending = await storeFor(options.ownerId).createPendingConsent({
    authorizationUrl: `${url.pathname}${url.search}`,
    bindingHash,
  });
  return pending.reference;
}

function answer(reference: string, secret: string) {
  return new Request(`${secureOrigin}/authorize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: `__Host-mcp-consent=${secret}`,
      Origin: secureOrigin,
    },
    body: new URLSearchParams({
      reference,
      decision: "allow",
      scope: "mcp:read",
    }),
  });
}

test("without a session (the adopted development user) the consent cookie alone binds the consent", async () => {
  const person = await createSecurePerson();
  const secret = newBindingSecret();
  const reference = await storedConsent({
    ownerId: person.ownerId,
    creatorSessionId: null,
    secret,
  });
  const { oauth, completeAuthorization } = fakeProvider();
  const store = storeFor(person.ownerId);

  const wrongBrowser = await runConsentRoute(
    answer(reference, newBindingSecret()),
    { ownerId: person.ownerId, store, oauth },
  );
  expect(wrongBrowser.status).toBe(400);
  expect(completeAuthorization).not.toHaveBeenCalled();

  const sameBrowser = await runConsentRoute(answer(reference, secret), {
    ownerId: person.ownerId,
    store,
    oauth,
  });
  expect(sameBrowser.status).toBe(302);
  expect(completeAuthorization).toHaveBeenCalledOnce();
  expect(await store.listMcpGrants()).toHaveLength(1);
});

test("a consent made with a session can't be answered without one, and the wrong session is refused", async () => {
  const person = await createSecurePerson();
  const secret = newBindingSecret();
  const reference = await storedConsent({
    ownerId: person.ownerId,
    creatorSessionId: person.sessionId,
    secret,
  });
  const { oauth, completeAuthorization } = fakeProvider();
  const store = storeFor(person.ownerId);

  const noSession = await runConsentRoute(answer(reference, secret), {
    ownerId: person.ownerId,
    store,
    oauth,
  });
  const otherSession = await runConsentRoute(answer(reference, secret), {
    ownerId: person.ownerId,
    sessionId: crypto.randomUUID(),
    store,
    oauth,
  });
  expect(noSession.status).toBe(400);
  expect(otherSession.status).toBe(400);
  expect(completeAuthorization).not.toHaveBeenCalled();

  const sameSession = await runConsentRoute(answer(reference, secret), {
    ownerId: person.ownerId,
    sessionId: person.sessionId,
    store,
    oauth,
  });
  expect(sameSession.status).toBe(302);
});

test("the stored binding is a hash that depends on the session id and holds neither it nor the secret", async () => {
  const secret = newBindingSecret();
  const sessionId = crypto.randomUUID();
  const withSession = await hashBindingSecret(secret, sessionId);
  const withOther = await hashBindingSecret(secret, crypto.randomUUID());
  const withoutSession = await hashBindingSecret(secret, null);
  expect(withSession).toMatch(/^[0-9a-f]{64}$/);
  expect(new Set([withSession, withOther, withoutSession]).size).toBe(3);
  expect(withSession).not.toContain(sessionId);
  expect(withSession).not.toContain(secret);
});
