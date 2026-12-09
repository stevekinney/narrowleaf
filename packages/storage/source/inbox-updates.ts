import { isUuid } from "@narrowleaf/domain/is-uuid";

/**
 * Hibernatable WebSockets that tell an open Inbox the owner's version changed
 * (documentation/decisions/0036-refresh-the-open-inbox-after-remote-capture.md). A message is only
 * `{ version }`: no task, no account, no content.
 */

/** The Worker's own request to the object names the session here; it never forwards a browser header. */
export const sessionHeaderName = "x-narrowleaf-session-id";

/** The close code a socket gets when its session is revoked or has expired. */
export const sessionEndedCloseCode = 4401;

type Attachment = { sessionId: string; expiresAt: number };

function isAttachment(value: unknown): value is Attachment {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "sessionId") === "string" &&
    typeof Reflect.get(value, "expiresAt") === "number" &&
    Object.keys(value).length === 2
  );
}

function readAttachment(socket: WebSocket): Attachment | null {
  const value: unknown = socket.deserializeAttachment();
  return isAttachment(value) ? value : null;
}

function activeExpiry(
  sql: SqlStorage,
  sessionId: string,
  now: number,
): number | null {
  const row = sql
    .exec<{ expires_at: number }>(
      "SELECT expires_at FROM sessions WHERE id = ? AND revoked_at IS NULL AND expires_at > ?",
      sessionId,
      now,
    )
    .toArray()[0];
  return row === undefined ? null : row.expires_at;
}

function versionMessage(version: number): string {
  return JSON.stringify({ version });
}

/**
 * Checks the session again and registers the socket in one synchronous step: nothing is awaited
 * between the read and `acceptWebSocket`, so a revocation either lands before this (no socket) or
 * after it (`closeSessionSockets` finds the socket). The expiry comes from the row, and the
 * attachment holds only the session id and that expiry.
 */
export function registerInboxSocket(
  state: DurableObjectState,
  request: Request,
  currentVersion: () => number,
): Response {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response(null, { status: 426 });
  }
  const sessionId = request.headers.get(sessionHeaderName);
  if (sessionId === null || !isUuid(sessionId)) {
    return new Response(null, { status: 401 });
  }
  const expiresAt = activeExpiry(state.storage.sql, sessionId, Date.now());
  if (expiresAt === null) return new Response(null, { status: 401 });
  const { 0: client, 1: server } = new WebSocketPair();
  state.acceptWebSocket(server);
  server.serializeAttachment({ sessionId, expiresAt } satisfies Attachment);
  // Reported before any later write is heard, so the browser can tell whether it missed one.
  server.send(versionMessage(currentVersion()));
  return new Response(null, { status: 101, webSocket: client });
}

/**
 * Sends `{ version }` to each socket whose session is still active and closes the rest instead.
 * Returns how many sockets were sent the version.
 */
export function publishInboxVersion(
  state: DurableObjectState,
  version: number,
): number {
  const now = Date.now();
  const checked = new Map<string, boolean>();
  let delivered = 0;
  for (const socket of state.getWebSockets()) {
    const attachment = readAttachment(socket);
    if (attachment === null || attachment.expiresAt <= now) {
      socket.close(sessionEndedCloseCode, "session-ended");
      continue;
    }
    let active = checked.get(attachment.sessionId);
    if (active === undefined) {
      active =
        activeExpiry(state.storage.sql, attachment.sessionId, now) !== null;
      checked.set(attachment.sessionId, active);
    }
    if (!active) {
      socket.close(sessionEndedCloseCode, "session-ended");
      continue;
    }
    socket.send(versionMessage(version));
    delivered += 1;
  }
  return delivered;
}

/** Closes every socket the session registered; other sessions' sockets stay open. */
export function closeSessionSockets(
  state: DurableObjectState,
  sessionId: string,
): void {
  for (const socket of state.getWebSockets()) {
    if (readAttachment(socket)?.sessionId === sessionId) {
      socket.close(sessionEndedCloseCode, "session-ended");
    }
  }
}

/** Finishes the closing handshake the browser started. */
export function finishSocketClose(socket: WebSocket, code: number): void {
  // 1005 and 1006 mean no code arrived; they can't be sent back.
  socket.close(code === 1005 || code === 1006 ? 1000 : code);
}
