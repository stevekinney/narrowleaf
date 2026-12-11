import { Button } from "@narrowleaf/components/button";
import { formatApprovalTime } from "@narrowleaf/domain/format-approval-time";
import { isUuid } from "@narrowleaf/domain/is-uuid";
import {
  Form,
  Link,
  redirect,
  useLoaderData,
  useRouteLoaderData,
} from "react-router";
import type { Route } from "./+types/profile-disconnect";
import type { loader as signedInLoader } from "./signed-in.tsx";
import { requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { notFound } from "../library/responses.ts";

export function meta() {
  return [{ title: "Disconnect · Narrowleaf" }];
}

/**
 * The confirmation a person without JavaScript reaches from Profile's Disconnect button. An id that
 * isn't one of this person's grants is a 404, and a grant that is already disconnected goes back to
 * Profile, so a stale link does nothing.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { user } = requireOwner(context, request);
  if (!isUuid(params.grantId)) throw notFound(context);
  const grant = await callDurableObject(
    async () => await user.getMcpGrant(params.grantId),
    { requestId: context.get(requestIdContext) },
  );
  if (grant === null) throw notFound(context);
  if (grant.revoked) throw redirect("/profile");
  return {
    id: grant.id,
    clientName: grant.clientName,
    createdAt: grant.createdAt,
  };
}

export default function DisconnectConfirmation() {
  const grant = useLoaderData<typeof loader>();
  const shared = useRouteLoaderData<typeof signedInLoader>("routes/signed-in");
  if (shared === undefined)
    throw new Error("The signed-in layout didn't load.");
  return (
    <div className="mx-auto flex max-w-170 flex-col gap-5 px-4 pt-5 pb-8 md:px-6 md:pt-10 md:pb-16">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl leading-tight font-semibold break-words md:text-3xl">
          Disconnect <span dir="auto">{grant.clientName}</span>?
        </h1>
        <p className="text-sm text-muted-foreground">
          {`Approved ${formatApprovalTime(grant.createdAt, shared.timeZone)}.`}
        </p>
      </div>
      <Form method="post" action="/profile" className="flex flex-wrap gap-2">
        <input type="hidden" name="intent" value="disconnect-application" />
        <input type="hidden" name="grantId" value={grant.id} />
        <Button type="submit" variant="destructive">
          Disconnect
        </Button>
        <Button variant="outline" render={<Link to="/profile" />}>
          Cancel
        </Button>
      </Form>
    </div>
  );
}
