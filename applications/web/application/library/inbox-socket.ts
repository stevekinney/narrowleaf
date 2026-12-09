import {
  browserTimers,
  type TimerHandle,
  type Timers,
} from "./inbox-refresh.ts";

/** Close code the Inbox object uses when the socket's session was revoked or expired. */
export const sessionEndedCloseCode = 4401;

/** The wait before each reconnect: 1, 2, 4 and 8 seconds, then 15 at most. */
export const reconnectDelaysMilliseconds = [1000, 2000, 4000, 8000, 15_000];

type SocketHandlers = {
  open: () => void;
  message: (data: unknown) => void;
  close: (code: number) => void;
};

/** The part of `WebSocket` this uses, so a test can pass a double. */
export type SocketLike = {
  listen: (handlers: SocketHandlers) => void;
  close: () => void;
};

function browserSocket(url: string): SocketLike {
  const socket = new WebSocket(url);
  return {
    listen(handlers) {
      socket.addEventListener("open", () => {
        handlers.open();
      });
      socket.addEventListener("message", (event) => {
        handlers.message(event.data);
      });
      socket.addEventListener("close", (event) => {
        handlers.close(event.code);
      });
    },
    close() {
      socket.close();
    },
  };
}

export type InboxSocketOptions = {
  url: string;
  /** Called with each `{ version }` the object sends, the first one on every connection included. */
  onVersion: (version: number) => void;
  /** Called when the object closed the socket because the session ended. */
  onSessionEnded: () => void;
  /** Called once when a connection attempt failed before it opened, as a refused handshake does. */
  onHandshakeFailed: () => void;
  createSocket?: (url: string) => SocketLike;
  isOnline?: () => boolean;
  timers?: Timers;
};

export type InboxSocket = {
  /** Connects now if there is no connection or pending attempt, and starts the backoff over. */
  resume: () => void;
  close: () => void;
};

function parseVersion(data: unknown): number | null {
  if (typeof data !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(data);
    if (typeof parsed !== "object" || parsed === null) return null;
    const version: unknown = Reflect.get(parsed, "version");
    return typeof version === "number" ? version : null;
  } catch {
    return null;
  }
}

/**
 * One socket for the mounted Inbox. After a close it reconnects with backoff while the browser is
 * online, and starts the backoff over after a successful handshake. It never reads anything from
 * a message except the version.
 */
export function openInboxSocket(options: InboxSocketOptions): InboxSocket {
  const timers = options.timers ?? browserTimers;
  const createSocket = options.createSocket ?? browserSocket;
  const isOnline = options.isOnline ?? (() => navigator.onLine);
  let current: SocketLike | null = null;
  let waiting: TimerHandle | null = null;
  let attempts = 0;
  let stopped = false;
  let failureReported = false;

  function cancelWait(): void {
    if (waiting === null) return;
    waiting.cancel();
    waiting = null;
  }

  function scheduleReconnect(): void {
    // Offline: `resume` runs on the next `online` event.
    if (stopped || waiting !== null || !isOnline()) return;
    const delay =
      reconnectDelaysMilliseconds[
        Math.min(attempts, reconnectDelaysMilliseconds.length - 1)
      ] ?? 15_000;
    attempts += 1;
    waiting = timers.set(() => {
      waiting = null;
      connect();
    }, delay);
  }

  function connect(): void {
    if (stopped) return;
    const socket = createSocket(options.url);
    current = socket;
    let opened = false;
    socket.listen({
      open() {
        if (current !== socket) return;
        opened = true;
        attempts = 0;
        failureReported = false;
      },
      message(data) {
        if (current !== socket) return;
        const version = parseVersion(data);
        if (version !== null) options.onVersion(version);
      },
      close(code) {
        if (current !== socket) return;
        current = null;
        if (code === sessionEndedCloseCode) options.onSessionEnded();
        if (!opened && !failureReported) {
          failureReported = true;
          options.onHandshakeFailed();
        }
        scheduleReconnect();
      },
    });
  }

  connect();

  return {
    resume() {
      if (stopped || current !== null) return;
      cancelWait();
      attempts = 0;
      connect();
    },
    close() {
      stopped = true;
      cancelWait();
      const socket = current;
      current = null;
      socket?.close();
    },
  };
}
