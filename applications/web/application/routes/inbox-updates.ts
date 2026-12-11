import { sessionHeaderName } from "@narrowleaf/storage/inbox-updates";
import type { Route } from "./+types/inbox-updates";
import { requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { isWebSocketUpgrade } from "../library/middleware/origin-check.ts";
import { ownerOrNull } from "../library/middleware/session.ts";
import { parseSessionCookie } from "../library/session-cookie.ts";

/**
 * The Inbox's update socket (documentation/decisions/0036-refresh-the-open-inbox-after-remote-capture.md).
 * `originCheck` ran first and refused a foreign Origin. The session middleware then asked the
 * Directory about the cookie's user id before opening that person's object to verify the secret.
 * Here the owner comes from that middleware, never from the path, a query, a header or the body,
 * and the object checks the session once more as it registers the socket.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  if (!isWebSocketUpgrade(request)) {
    return new Response(null, {
      status: 426,
      headers: { Upgrade: "websocket" },
    });
  }
  const owner = ownerOrNull(context);
  const session = parseSessionCookie(request);
  // A development user adopted without a cookie has no session to hold the socket open with.
  if (owner === null || session === null || session.userId !== owner.ownerId) {
    return new Response(null, { status: 401 });
  }
  // A new request: nothing the browser sent, not its cookie or its headers, reaches the object.
  const handshake = new Request("https://user.internal/inbox/updates", {
    headers: { Upgrade: "websocket", [sessionHeaderName]: session.sessionId },
  });
  return callDurableObject(() => owner.user.fetch(handshake), {
    requestId: context.get(requestIdContext),
  });
}
