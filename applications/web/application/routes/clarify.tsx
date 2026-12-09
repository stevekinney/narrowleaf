import { data, isRouteErrorResponse, useLoaderData } from "react-router";
import type { Route } from "./+types/clarify";
import { ClarifyForm } from "../components/clarify-form.tsx";
import { ConnectionBanners } from "../components/connection-banners.tsx";
import { clarifyTask } from "../library/clarify-task.ts";
import { requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { notFound } from "../library/responses.ts";
import { StatusRegion } from "../library/status-announcement.tsx";

export function meta() {
  return [{ title: "Clarify · Narrowleaf" }];
}

/** Only an open capture with nothing made from it can be clarified; anything else is a 404. */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { user } = requireOwner(context, request);
  const capture = await callDurableObject(
    async () => await user.findOpenCapture(params.taskId),
    { requestId: context.get(requestIdContext) },
  );
  if (capture === null) throw notFound(context);
  return { title: capture.title };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const form = await request.formData();
  return clarifyTask({ context, request, form, sourceId: params.taskId });
}

/**
 * Without this, a fetcher whose request fails sends its error to the route's error boundary and
 * replaces the page the person is typing on.
 */
/** A network failure or a 503/429 from the edge is the retry form; anything else is the error page. */
function isRetryable(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  return (
    isRouteErrorResponse(error) &&
    (error.status === 503 || error.status === 429)
  );
}

export async function clientAction({ serverAction }: Route.ClientActionArgs) {
  try {
    return await serverAction();
  } catch (error) {
    // A saved action redirects to the Inbox, and a server 500 reaches the error boundary with its
    // request id: only an unreachable server or an overloaded one keeps the person on the form.
    if (!isRetryable(error)) throw error;
    return data({ error: "unavailable" }, { status: 503 });
  }
}

export default function Clarify() {
  const { title } = useLoaderData<typeof loader>();
  return (
    <div className="mx-auto flex max-w-170 flex-col gap-5 px-4 pt-5 pb-6 md:gap-6 md:px-6 md:pt-10 md:pb-16">
      <h1 className="text-2xl leading-tight font-semibold md:text-3xl">
        Clarify
      </h1>
      <ConnectionBanners />
      <StatusRegion />
      <ClarifyForm originalTitle={title} />
    </div>
  );
}
