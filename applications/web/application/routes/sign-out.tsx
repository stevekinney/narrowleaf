import { redirect } from "react-router";
import type { Route } from "./+types/sign-out";
import {
  ownerIdContext,
  ownerStoreContext,
  requestIdContext,
} from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import {
  clearSessionCookie,
  parseSessionCookie,
} from "../library/session-cookie.ts";

// A resource route. It never calls `requireOwner`, so signing out twice is harmless.
export async function action({ request, context }: Route.ActionArgs) {
  const ownerId = context.get(ownerIdContext);
  const ownerStore = context.get(ownerStoreContext);
  const session = parseSessionCookie(request);
  // A development user adopted without a cookie has no session to revoke.
  if (ownerStore !== null && session !== null && session.userId === ownerId) {
    await callDurableObject(() => ownerStore.revokeSession(session.sessionId), {
      requestId: context.get(requestIdContext),
    });
  }
  return redirect("/sign-in?notice=signed-out", {
    status: 303,
    headers: { "Set-Cookie": clearSessionCookie(request.url) },
  });
}

export function loader() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
