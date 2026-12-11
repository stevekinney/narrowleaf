import type { Route } from "./+types/development-seed";
import { sampleTaskTitles } from "../../test-support/sample-task-titles.ts";
import { requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { notFound } from "../library/responses.ts";

// Development only: adds the sample tasks to the signed-in person's Inbox
// (documentation/decisions/0042-adopt-the-development-user-on-named-local-hosts.md).
export async function action({ request, context }: Route.ActionArgs) {
  if (!import.meta.env.DEV) throw notFound(context);
  const { ownerId, user } = requireOwner(context, request);
  const seeded = await callDurableObject(
    () => user.seedSampleTasks(sampleTaskTitles),
    { requestId: context.get(requestIdContext) },
  );
  return Response.json({ ownerId, seeded });
}

export function loader({ context }: Route.LoaderArgs) {
  if (!import.meta.env.DEV) throw notFound(context);
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
