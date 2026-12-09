import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";

export const origin = "http://example.com";

export type Handshake = { cookie?: string; origin?: string | null };

/** The handshake a browser makes: an upgrade `GET` with the page's own `Origin` and its cookie. */
export function handshake(
  options: Handshake & { headers?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    Upgrade: "websocket",
    ...options.headers,
  };
  const sentOrigin = options.origin === undefined ? origin : options.origin;
  if (sentOrigin !== null) headers.Origin = sentOrigin;
  if (options.cookie !== undefined) headers.Cookie = options.cookie;
  return exports.default.fetch(`${origin}/inbox/updates`, {
    redirect: "manual",
    headers,
  });
}

export type Listener = {
  socket: WebSocket;
  /** Every message received so far, parsed. */
  messages: unknown[];
  closed: { code: number; reason: string } | null;
};

/** Accepts the client end of a response with a socket, and records what it receives. */
export function listen(response: Response): Listener {
  const { webSocket } = response;
  if (webSocket === null) {
    throw new Error(
      `No socket: the handshake answered ${String(response.status)}.`,
    );
  }
  webSocket.accept();
  const listener: Listener = { socket: webSocket, messages: [], closed: null };
  webSocket.addEventListener("message", (event) => {
    listener.messages.push(JSON.parse(String(event.data)));
  });
  webSocket.addEventListener("close", (event) => {
    listener.closed = { code: event.code, reason: event.reason };
  });
  return listener;
}

export async function settle(milliseconds = 30): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function waitUntil(
  condition: () => boolean,
  description: string,
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (condition()) return;
    await settle(10);
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

/** `session` on localhost and `__Host-session` elsewhere, from a `Cookie` header value. */
export function cookieNameOf(cookie: string): string {
  return cookie.split("=")[0] ?? "";
}

/** The cookie's session id, from a `Cookie` header value of the form `name=user.session.secret`. */
export function sessionIdOf(cookie: string): string {
  const [, sessionId] = cookie.split("=")[1]?.split(".") ?? [];
  if (sessionId === undefined) throw new Error("No session id in the cookie.");
  return sessionId;
}

export function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

/** What each open socket on the person's object holds as its attachment. */
export function attachmentsOf(ownerId: string): Promise<unknown[]> {
  return runInDurableObject(storeFor(ownerId), (_instance, state) =>
    state
      .getWebSockets()
      .map((socket): unknown => socket.deserializeAttachment()),
  );
}

export function revokeSessionDirectly(
  ownerId: string,
  cookie: string,
): Promise<void> {
  return storeFor(ownerId).revokeSession(sessionIdOf(cookie));
}
