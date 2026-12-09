import { normalizeTimeZone } from "@narrowleaf/domain/time-zone";
import { Outlet, useLoaderData, useLocation } from "react-router";
import type { Route } from "./+types/signed-in";
import { SignedInHeader } from "../components/signed-in-header.tsx";
import { requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { useInboxTotalForBadge } from "../library/live-inbox-total.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { serverError } from "../library/responses.ts";
import { skipLinkTextFor } from "../library/signed-in-navigation.ts";

// `now` is read once, here, so the server and the browser print the same times
// (documentation/decisions/0019-each-person-has-a-time-zone.md).
export async function loader({ request, context }: Route.LoaderArgs) {
  const { user } = requireOwner(context, request);
  const options = { requestId: context.get(requestIdContext) };
  const [profile, inbox] = await Promise.all([
    callDurableObject(() => user.getProfile(), options),
    callDurableObject(() => user.inboxSummary(), options),
  ]);
  if (profile === null) throw serverError(context);
  return {
    displayName: profile.displayName,
    inboxTotal: inbox.total,
    inboxVersion: inbox.version,
    timeZone: normalizeTimeZone(profile.timeZone),
    now: Date.now(),
  };
}

export default function SignedIn() {
  const { displayName, inboxTotal, inboxVersion } =
    useLoaderData<typeof loader>();
  const { pathname } = useLocation();
  const badgeTotal = useInboxTotalForBadge({
    total: inboxTotal,
    version: inboxVersion,
  });
  return (
    <>
      <a href="#main" className="skip-link">
        {skipLinkTextFor(pathname)}
      </a>
      <SignedInHeader displayName={displayName} inboxTotal={badgeTotal} />
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}
