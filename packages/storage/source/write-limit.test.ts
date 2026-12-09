import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";
import { takeWriteAllowance, type WriteAllowance } from "./write-limit.ts";

type LimitRow = { window_started_at: number; count: number };

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

/** Takes one allowance inside a transaction, after optionally setting the row, and returns both. */
function takeAllowance(
  now: number,
  existing?: LimitRow,
): Promise<{ result: WriteAllowance; row: LimitRow | undefined }> {
  return runInDurableObject(freshStore(), (_instance, state) =>
    state.storage.transactionSync(() => {
      if (existing !== undefined) {
        state.storage.sql.exec(
          "INSERT INTO write_limit (id, window_started_at, count) VALUES (1, ?, ?)",
          existing.window_started_at,
          existing.count,
        );
      }
      const result = takeWriteAllowance(state.storage.sql, now);
      const row = state.storage.sql
        .exec<LimitRow>("SELECT window_started_at, count FROM write_limit")
        .toArray()[0];
      return { result, row };
    }),
  );
}

test("the first call makes the row with count 1 and allows", async () => {
  const { result, row } = await takeAllowance(5_000_000);
  expect(result).toEqual({ allowed: true });
  expect(row).toEqual({ window_started_at: 5_000_000, count: 1 });
});

test("a window of exactly 60,000 ms is still inside, so count 120 is refused", async () => {
  const now = 5_000_000;
  const { result, row } = await takeAllowance(now, {
    window_started_at: now - 60_000,
    count: 120,
  });
  expect(result).toEqual({ allowed: false, retryAfterSeconds: 1 });
  expect(row?.count).toBe(120);
});

test("a window older than 60,000 ms resets to count 1 and allows", async () => {
  const now = 5_000_000;
  const { result, row } = await takeAllowance(now, {
    window_started_at: now - 60_001,
    count: 120,
  });
  expect(result).toEqual({ allowed: true });
  expect(row).toEqual({ window_started_at: now, count: 1 });
});

test("retryAfterSeconds is 1 near the end of the window and 60 at the start", async () => {
  const now = 5_000_000;
  const nearEnd = await takeAllowance(now, {
    window_started_at: now - 59_500,
    count: 120,
  });
  expect(nearEnd.result).toEqual({ allowed: false, retryAfterSeconds: 1 });
  const atStart = await takeAllowance(now, {
    window_started_at: now - 1,
    count: 120,
  });
  expect(atStart.result).toEqual({ allowed: false, retryAfterSeconds: 60 });
});

test("a call below the limit adds one to the count", async () => {
  const now = 5_000_000;
  const { result, row } = await takeAllowance(now, {
    window_started_at: now - 1000,
    count: 119,
  });
  expect(result).toEqual({ allowed: true });
  expect(row?.count).toBe(120);
});
