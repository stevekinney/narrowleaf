import { expect, test } from "vitest";
import { createFakeClock } from "../../test-support/fake-clock.ts";
import { createInboxRefresh, type RefreshResult } from "./inbox-refresh.ts";

type Reader = {
  /** Resolves the oldest read that is still waiting. */
  answer: (result: RefreshResult) => Promise<void>;
  calls: number[];
  read: () => Promise<RefreshResult>;
};

/** Reads the test answers by hand; `calls` holds the fake time of each read. */
function manualReader(now: () => number, flush: () => Promise<void>): Reader {
  const waiting: ((result: RefreshResult) => void)[] = [];
  const calls: number[] = [];
  return {
    calls,
    read: () =>
      new Promise((resolve) => {
        calls.push(now());
        waiting.push(resolve);
      }),
    answer: async (result) => {
      waiting.shift()?.(result);
      await flush();
    },
  };
}

const unavailable: RefreshResult = {
  kind: "unavailable",
  retryAfterSeconds: null,
};

function start(renderedVersion = 5) {
  const clock = createFakeClock();
  const reader = manualReader(clock.now, clock.flush);
  const failures: boolean[] = [];
  let ended = 0;
  const refresh = createInboxRefresh({
    read: reader.read,
    renderedVersion,
    timers: clock.timers,
    onFailureChange: (failed) => failures.push(failed),
    onSessionEnded: () => {
      ended += 1;
    },
  });
  return { clock, reader, refresh, failures, ended: () => ended };
}

test("a version the page already has reads nothing, a newer one reads once", async () => {
  const { clock, reader, refresh } = start(5);
  refresh.notify(5);
  refresh.notify(4);
  await clock.flush();
  expect(reader.calls).toEqual([]);
  refresh.notify(6);
  await clock.flush();
  expect(reader.calls).toEqual([0]);
  await reader.answer({ kind: "data", version: 6 });
  await clock.advance(60_000);
  expect(reader.calls).toEqual([0]);
});

test("versions that arrive during a read are coalesced into one more read", async () => {
  const { clock, reader, refresh } = start(5);
  refresh.notify(6);
  await clock.flush();
  refresh.notify(7);
  refresh.notify(9);
  refresh.notify(8);
  await clock.flush();
  expect(reader.calls).toHaveLength(1);
  await reader.answer({ kind: "data", version: 6 });
  expect(reader.calls).toHaveLength(2);
  await reader.answer({ kind: "data", version: 9 });
  await clock.advance(60_000);
  expect(reader.calls).toHaveLength(2);
});

test("a failed read tries again after 1 s, then 2 s, then offers a manual retry", async () => {
  const { clock, reader, refresh, failures } = start(5);
  refresh.notify(6);
  await clock.flush();
  await reader.answer(unavailable);
  await clock.advance(999);
  expect(reader.calls).toHaveLength(1);
  await clock.advance(1);
  expect(reader.calls).toEqual([0, 1000]);

  await reader.answer(unavailable);
  await clock.advance(1999);
  expect(reader.calls).toHaveLength(2);
  await clock.advance(1);
  expect(reader.calls).toEqual([0, 1000, 3000]);
  expect(failures).toEqual([]);

  await reader.answer(unavailable);
  expect(failures).toEqual([true]);
  await clock.advance(120_000);
  expect(reader.calls).toHaveLength(3);
  expect(clock.pending()).toBe(0);
});

test("a longer Retry-After wins and a shorter one doesn't speed the retry up", async () => {
  const { clock, reader, refresh } = start(5);
  refresh.notify(6);
  await clock.flush();
  await reader.answer({ kind: "unavailable", retryAfterSeconds: 5 });
  await clock.advance(4999);
  expect(reader.calls).toHaveLength(1);
  await clock.advance(1);
  expect(reader.calls).toEqual([0, 5000]);

  await reader.answer({ kind: "unavailable", retryAfterSeconds: 0.5 });
  await clock.advance(1999);
  expect(reader.calls).toHaveLength(2);
  await clock.advance(1);
  expect(reader.calls).toHaveLength(3);
});

test("after the retries the greatest pending version stays, and Try again reads once and clears the failure", async () => {
  const { clock, reader, refresh, failures } = start(5);
  refresh.notify(6);
  await clock.flush();
  await reader.answer(unavailable);
  await clock.advance(1000);
  await reader.answer(unavailable);
  await clock.advance(2000);
  refresh.notify(8);
  await reader.answer(unavailable);
  expect(failures).toEqual([true]);

  // New news while the failure shows doesn't start a read behind the person's back.
  refresh.notify(10);
  await clock.advance(120_000);
  expect(reader.calls).toHaveLength(3);

  refresh.retry();
  await clock.flush();
  expect(failures).toEqual([true, false]);
  expect(reader.calls).toHaveLength(4);
  await reader.answer({ kind: "data", version: 10 });
  await clock.advance(60_000);
  expect(reader.calls).toHaveLength(4);
  expect(failures).toEqual([true, false]);
});

test("a manual retry that fails shows the failure again, with no automatic tries", async () => {
  const { clock, reader, refresh, failures } = start(5);
  refresh.notify(6);
  await clock.flush();
  await reader.answer(unavailable);
  await clock.advance(1000);
  await reader.answer(unavailable);
  await clock.advance(2000);
  await reader.answer(unavailable);
  refresh.retry();
  await clock.flush();
  await reader.answer(unavailable);
  expect(failures).toEqual([true, false, true]);
  await clock.advance(60_000);
  expect(reader.calls).toHaveLength(4);
});

test("a late older answer never lowers what the page knows", async () => {
  const { clock, reader, refresh } = start(5);
  refresh.notify(8);
  await clock.flush();
  refresh.setKnownVersion(9);
  await reader.answer({ kind: "data", version: 7 });
  await clock.advance(60_000);
  expect(reader.calls).toHaveLength(1);
  refresh.notify(9);
  await clock.flush();
  expect(reader.calls).toHaveLength(1);
  refresh.notify(10);
  await clock.flush();
  expect(reader.calls).toHaveLength(2);
});

test("a page that got newer data another way ends the wait and the failure", async () => {
  const { clock, reader, refresh, failures } = start(5);
  refresh.notify(6);
  await clock.flush();
  await reader.answer(unavailable);
  expect(clock.pending()).toBe(1);
  refresh.setKnownVersion(6);
  expect(clock.pending()).toBe(0);
  await clock.advance(10_000);
  expect(reader.calls).toHaveLength(1);
  expect(failures).toEqual([]);
});

test("a session that ended stops everything and is never retried", async () => {
  const { clock, reader, refresh, ended } = start(5);
  refresh.notify(6);
  await clock.flush();
  await reader.answer({ kind: "session-ended" });
  expect(ended()).toBe(1);
  refresh.notify(7);
  refresh.check();
  refresh.retry();
  await clock.advance(120_000);
  expect(reader.calls).toHaveLength(1);
  expect(ended()).toBe(1);
});

test("check reads once even when no version is newer", async () => {
  const { clock, reader, refresh } = start(5);
  refresh.check();
  await clock.flush();
  expect(reader.calls).toEqual([0]);
  await reader.answer({ kind: "data", version: 5 });
  await clock.advance(60_000);
  expect(reader.calls).toHaveLength(1);
});

test("a check that fails is retried on the same schedule and ends in the manual retry", async () => {
  const { clock, reader, refresh, failures } = start(5);
  refresh.check();
  await clock.flush();
  await reader.answer(unavailable);
  await clock.advance(1000);
  expect(reader.calls).toEqual([0, 1000]);
  await reader.answer(unavailable);
  await clock.advance(2000);
  expect(reader.calls).toEqual([0, 1000, 3000]);
  expect(failures).toEqual([]);
  await reader.answer(unavailable);
  expect(failures).toEqual([true]);
});

test("a check that finally reads clears the forced retry", async () => {
  const { clock, reader, refresh } = start(5);
  refresh.check();
  await clock.flush();
  await reader.answer(unavailable);
  await clock.advance(1000);
  await reader.answer({ kind: "data", version: 5 });
  await clock.advance(60_000);
  expect(reader.calls).toEqual([0, 1000]);
});

test("stopping cancels a read that is waiting to retry", async () => {
  const { clock, reader, refresh } = start(5);
  refresh.notify(6);
  await clock.flush();
  await reader.answer(unavailable);
  refresh.stop();
  await clock.advance(60_000);
  expect(reader.calls).toHaveLength(1);
});
