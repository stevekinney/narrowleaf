import { expect, test } from "vitest";
import { createFakeClock } from "../../test-support/fake-clock.ts";
import {
  openInboxSocket,
  sessionEndedCloseCode,
  type SocketLike,
} from "./inbox-socket.ts";

type Handlers = Parameters<SocketLike["listen"]>[0];

function setup(options: { online?: boolean } = {}) {
  const clock = createFakeClock();
  const created: { url: string; handlers: Handlers; closed: boolean }[] = [];
  const versions: number[] = [];
  let sessionEnded = 0;
  let handshakeFailures = 0;
  let online = options.online ?? true;
  const socket = openInboxSocket({
    url: "wss://example.com/inbox/updates",
    timers: clock.timers,
    isOnline: () => online,
    onVersion: (version) => versions.push(version),
    onSessionEnded: () => {
      sessionEnded += 1;
    },
    onHandshakeFailed: () => {
      handshakeFailures += 1;
    },
    createSocket: (url) => {
      const record = { url, handlers: null as Handlers | null, closed: false };
      created.push({
        url,
        get handlers() {
          if (record.handlers === null) throw new Error("not listening");
          return record.handlers;
        },
        get closed() {
          return record.closed;
        },
      });
      return {
        listen: (handlers) => {
          record.handlers = handlers;
        },
        close: () => {
          record.closed = true;
        },
      };
    },
  });
  return {
    clock,
    created,
    versions,
    socket,
    setOnline: (value: boolean) => {
      online = value;
    },
    counts: () => ({ sessionEnded, handshakeFailures }),
  };
}

function latest<Item>(items: Item[]): Item {
  const item = items.at(-1);
  if (item === undefined) throw new Error("Nothing was created.");
  return item;
}

test("each version the object sends is passed on, the first on every connection too", () => {
  const { created, versions } = setup();
  const first = latest(created);
  first.handlers.open();
  first.handlers.message(JSON.stringify({ version: 4 }));
  first.handlers.message(JSON.stringify({ version: 5 }));
  first.handlers.message("not json");
  first.handlers.message(JSON.stringify({ version: "5" }));
  first.handlers.message(new ArrayBuffer(2));
  expect(versions).toEqual([4, 5]);
});

test("it reconnects after 1, 2, 4, 8 and then 15 seconds, and stays at 15", async () => {
  const { clock, created } = setup();
  const gaps: number[] = [];
  for (let attempt = 0; attempt < 7; attempt += 1) {
    latest(created).handlers.close(1006);
    gaps.push(await clock.advanceToNext());
  }
  expect(gaps).toEqual([1000, 2000, 4000, 8000, 15_000, 15_000, 15_000]);
  expect(created).toHaveLength(8);
});

test("a successful handshake starts the delay over", async () => {
  const { clock, created } = setup();
  latest(created).handlers.close(1006);
  await clock.advance(1000);
  latest(created).handlers.close(1006);
  await clock.advance(2000);
  expect(created).toHaveLength(3);
  latest(created).handlers.open();
  latest(created).handlers.close(1006);
  await clock.advance(999);
  expect(created).toHaveLength(3);
  await clock.advance(1);
  expect(created).toHaveLength(4);
});

test("it waits while offline and connects at once on the next online event", async () => {
  const { clock, created, socket, setOnline } = setup();
  setOnline(false);
  latest(created).handlers.close(1006);
  await clock.advance(60_000);
  expect(created).toHaveLength(1);
  setOnline(true);
  socket.resume();
  expect(created).toHaveLength(2);
});

test("a refused handshake is reported once per streak, and the end of a session when the object says so", async () => {
  const { clock, created, counts } = setup();
  latest(created).handlers.close(1006);
  await clock.advance(1000);
  latest(created).handlers.close(1006);
  await clock.advance(2000);
  expect(counts().handshakeFailures).toBe(1);
  latest(created).handlers.open();
  latest(created).handlers.close(sessionEndedCloseCode);
  expect(counts()).toEqual({ sessionEnded: 1, handshakeFailures: 1 });
});

test("closing stops it for good", async () => {
  const { clock, created, socket } = setup();
  const first = latest(created);
  socket.close();
  expect(first.closed).toBe(true);
  first.handlers.close(1000);
  socket.resume();
  await clock.advance(60_000);
  expect(created).toHaveLength(1);
});

test("a closed socket's late messages are ignored", () => {
  const { created, versions } = setup();
  const first = latest(created);
  first.handlers.close(1006);
  first.handlers.message(JSON.stringify({ version: 9 }));
  expect(versions).toEqual([]);
});
