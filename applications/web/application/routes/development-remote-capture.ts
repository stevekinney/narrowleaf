import type { Route } from "./+types/development-remote-capture";
import { requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { notFound } from "../library/responses.ts";

// Development only: stands in for a capture that arrives from another client, so the open Inbox's
// live refresh can be tried and tested before the MCP capture tool exists. It makes the same call
// the tool makes once it has checked a grant: `captureAndPublish` on the signed-in person's own
// object. The owner is the cookie's, like every route's; nothing in the request picks one.
export async function action({ request, context }: Route.ActionArgs) {
  if (!import.meta.env.DEV) throw notFound(context);
  const { user } = requireOwner(context, request);
  const form = await request.formData();
  const givenId = form.get("id");
  const givenTitle = form.get("title");
  const id = typeof givenId === "string" ? givenId : crypto.randomUUID();
  const title = typeof givenTitle === "string" ? givenTitle : "";
  const result = await callDurableObject(
    async () => await user.captureAndPublish(id, title),
    { requestId: context.get(requestIdContext) },
  );
  return Response.json(result);
}

export function loader({ context }: Route.LoaderArgs) {
  if (!import.meta.env.DEV) throw notFound(context);
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
