import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { isUuid } from "@narrowleaf/domain/is-uuid";
import type { McpScope } from "@narrowleaf/domain/mcp-scopes";
import { data, redirect, useActionData } from "react-router";
import type { Route } from "./+types/oauth-authorize";
import { ConsentError } from "../components/consent-error.tsx";
import { ConsentForm } from "../components/consent-form.tsx";
import { oauthContext, requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import {
  hashBindingSecret,
  newBindingSecret,
  readBindingSecret,
  serializeBindingCookie,
} from "../library/mcp/consent-binding.ts";
import {
  authorizationTarget,
  clientNameFor,
  connectFailedMessage,
  denialRedirect,
  invalidRequestMessage,
  parseAuthorization,
  postedScopes,
  scopeRequiredMessage,
  scopeWidenedMessage,
  staleConsentMessage,
} from "../library/mcp/consent.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { notFound } from "../library/responses.ts";

type Context = Route.ActionArgs["context"];
type Owner = ReturnType<typeof requireOwner>;

const noStore = { "Cache-Control": "no-store" };

export function meta() {
  return [{ title: "Connect · Narrowleaf" }];
}

/** The consent page carries the browser-binding cookie, which the loader sets. */
export function headers({ loaderHeaders, actionHeaders }: Route.HeadersArgs) {
  const merged = new Headers(loaderHeaders);
  for (const [name, value] of actionHeaders) merged.set(name, value);
  merged.set("Cache-Control", "no-store");
  return merged;
}

function requireOauth(context: Context): OAuthHelpers {
  const oauth = context.get(oauthContext);
  if (oauth === null) throw notFound(context);
  return oauth;
}

/**
 * Validates the whole OAuth request with the provider before anything else: an invalid one never
 * reaches sign-in. A valid one that arrives signed out is sent through passkey sign-in and back
 * here, and only then does the person's own store hold a pending consent for it.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const oauth = requireOauth(context);
  const parsed = await parseAuthorization(oauth, request);
  if (!parsed.ok) {
    if (parsed.redirectTo !== null) throw redirect(parsed.redirectTo);
    return data(
      { view: "invalid" as const },
      { status: 400, headers: noStore },
    );
  }
  const { user } = requireOwner(context, request);
  const secret = readBindingSecret(request) ?? newBindingSecret();
  const bindingHash = await hashBindingSecret(secret);
  if (bindingHash === null) throw notFound(context);
  const options = { requestId: context.get(requestIdContext) };
  const [clientName, pending] = await Promise.all([
    clientNameFor(oauth, parsed.authRequest.clientId),
    callDurableObject(
      () =>
        user.createPendingConsent({
          authorizationUrl: authorizationTarget(request),
          bindingHash,
        }),
      options,
    ),
  ]);
  return data(
    {
      view: "consent" as const,
      clientName,
      reference: pending.reference,
      requested: parsed.requested,
    },
    {
      headers: {
        ...noStore,
        "Set-Cookie": serializeBindingCookie(secret, request.url),
      },
    },
  );
}

type ConsentInput = {
  owner: Owner;
  oauth: OAuthHelpers;
  context: Context;
  reference: string;
  bindingHash: string;
};

const staleResponse = () =>
  data({ view: "stale" as const }, { status: 400, headers: noStore });

function refused(message: string, selected: McpScope[]) {
  return data(
    { view: "refused" as const, error: message, selected },
    { status: 422, headers: noStore },
  );
}

async function deny(input: ConsentInput, authRequestFor: Request) {
  const { owner, oauth, context, reference, bindingHash } = input;
  const options = { requestId: context.get(requestIdContext) };
  const parsed = await parseAuthorization(oauth, authRequestFor);
  const used = await callDurableObject(
    async () => await owner.user.consumePendingConsent(reference, bindingHash),
    options,
  );
  if (used === null || !parsed.ok) return staleResponse();
  throw redirect(denialRedirect(parsed.authRequest));
}

/** Both refusals leave the pending consent live and grant nothing. */
function selectionProblem(form: FormData, requested: McpScope[]) {
  const { chosen, unsupported } = postedScopes(form);
  const inRequest = chosen.filter((scope) => requested.includes(scope));
  if (unsupported || inRequest.length !== chosen.length) {
    return refused(scopeWidenedMessage, inRequest);
  }
  return chosen.length === 0 ? refused(scopeRequiredMessage, []) : null;
}

async function allow(
  input: ConsentInput,
  form: FormData,
  authorization: Request,
) {
  const { owner, oauth, context, reference, bindingHash } = input;
  const parsed = await parseAuthorization(oauth, authorization);
  if (!parsed.ok) return staleResponse();
  const problem = selectionProblem(form, parsed.requested);
  if (problem !== null) return problem;
  const { chosen } = postedScopes(form);
  const options = { requestId: context.get(requestIdContext) };
  const clientName = await clientNameFor(oauth, parsed.authRequest.clientId);
  const approved = await callDurableObject(
    async () =>
      await owner.user.approvePendingConsent(reference, bindingHash, {
        clientName,
        scopes: chosen,
      }),
    options,
  );
  if (approved === null) return staleResponse();
  try {
    const { redirectTo } = await oauth.completeAuthorization({
      request: parsed.authRequest,
      userId: owner.ownerId,
      metadata: { applicationGrantId: approved.grantId },
      scope: chosen,
      props: { ownerId: owner.ownerId, applicationGrantId: approved.grantId },
      // Each approval stands alone, even for the same client.
      revokeExistingGrants: false,
    });
    throw redirect(redirectTo);
  } catch (error) {
    if (error instanceof Response) throw error;
    // The provider never issued a code, so the approval can't be used: disconnect it again.
    await callDurableObject(
      async () => await owner.user.revokeMcpGrant(approved.grantId),
      options,
    ).catch(() => null);
    return data(
      { view: "failed" as const, selected: chosen },
      { status: 503, headers: noStore },
    );
  }
}

/**
 * The reference, the browser binding cookie and this owner's store all have to agree. The stored
 * URL is parsed with the provider again before anything is granted, and the reference is used up
 * before a grant exists, on denial too.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const oauth = requireOauth(context);
  const owner = requireOwner(context, request);
  const form = await request.formData();
  const reference = form.get("reference");
  const secret = readBindingSecret(request);
  const bindingHash = secret === null ? null : await hashBindingSecret(secret);
  if (typeof reference !== "string" || !isUuid(reference))
    return staleResponse();
  if (bindingHash === null) return staleResponse();
  const options = { requestId: context.get(requestIdContext) };
  const pending = await callDurableObject(
    async () => await owner.user.peekPendingConsent(reference, bindingHash),
    options,
  );
  if (pending === null) return staleResponse();
  const authorization = new Request(
    new URL(pending.authorizationUrl, request.url),
  );
  const input = { owner, oauth, context, reference, bindingHash };
  switch (form.get("decision")) {
    case "allow": {
      return await allow(input, form, authorization);
    }
    case "deny": {
      return await deny(input, authorization);
    }
    default: {
      return staleResponse();
    }
  }
}

export default function Authorize({ loaderData }: Route.ComponentProps) {
  const actionData = useActionData<typeof action>();
  if (loaderData.view === "invalid") {
    return (
      <ConsentError heading="Can’t connect" message={invalidRequestMessage} />
    );
  }
  if (actionData?.view === "stale") {
    return (
      <ConsentError heading="Can’t connect" message={staleConsentMessage} />
    );
  }
  const selected =
    actionData !== undefined && "selected" in actionData
      ? actionData.selected
      : loaderData.requested;
  return (
    <ConsentForm
      clientName={loaderData.clientName}
      reference={loaderData.reference}
      requested={loaderData.requested}
      selected={selected}
      error={actionData?.view === "refused" ? actionData.error : null}
      failure={actionData?.view === "failed" ? connectFailedMessage : null}
    />
  );
}
