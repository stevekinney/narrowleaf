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
  pauseAdoptionCookie,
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
  const headers = new Headers();
  headers.append("Set-Cookie", clearSessionCookie(request.url));
  // Without this, local adoption would sign the person straight back in as the development user.
  if (import.meta.env.DEV) headers.append("Set-Cookie", pauseAdoptionCookie());
  return redirect("/sign-in?notice=signed-out", { status: 303, headers });
}

export function loader() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
