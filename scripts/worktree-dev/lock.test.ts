import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkoutIdentity } from "./checkout.ts";
import { withCheckoutLock } from "./lock.ts";

const identity = checkoutIdentity({ branch: "lock-test" });
const freshDirectory = () =>
  mkdtempSync(join(tmpdir(), "narrowleaf-lock-test-"));

describe("withCheckoutLock", () => {
  it("runs one piece of work at a time", async () => {
    const directory = freshDirectory();
    const log: string[] = [];
    const work = (name: string) => async () => {
      log.push(`${name} in`);
      await new Promise((resolve) => setTimeout(resolve, 20));
      log.push(`${name} out`);
    };
    await Promise.all([
      withCheckoutLock(identity, work("a"), { directory }),
      withCheckoutLock(identity, work("b"), { directory }),
    ]);
    expect(log).toEqual(["a in", "a out", "b in", "b out"]);
  });

  it("releases the lock when the work throws", async () => {
    const directory = freshDirectory();
    await expect(
      withCheckoutLock(identity, () => Promise.reject(new Error("boom")), {
        directory,
      }),
    ).rejects.toThrow("boom");
    const again = await withCheckoutLock(identity, () => Promise.resolve(1), {
      directory,
    });
    expect(again).toEqual({ acquired: true, value: 1 });
  });

  it("takes over a lock whose process is gone", async () => {
    const directory = freshDirectory();
    const first = await withCheckoutLock(identity, () => Promise.resolve(0), {
      directory,
    });
    expect(first.acquired).toBe(true);
    // Leave a lock behind, held by a pid that can't exist.
    const { createHash } = await import("node:crypto");
    const key = createHash("sha256").update(identity.path).digest("hex");
    const path = join(directory, `narrowleaf-start-${key.slice(0, 16)}.lock`);
    mkdirSync(path);
    writeFileSync(
      join(path, "holder"),
      JSON.stringify({ pid: 2_147_483_646, at: Date.now() }),
    );
    const taken = await withCheckoutLock(identity, () => Promise.resolve(2), {
      directory,
    });
    expect(taken).toEqual({ acquired: true, value: 2 });
  });

  it("gives up and says so when a live holder keeps the lock", async () => {
    const directory = freshDirectory();
    let release: () => void = () => undefined;
    const held = withCheckoutLock(
      identity,
      () => new Promise<void>((resolve) => (release = resolve)),
      { directory },
    );
    // Each reading moves 5 s, so the 30 s deadline comes before the 60 s abandonment limit.
    let clock = Date.now();
    const blocked = await withCheckoutLock(identity, () => Promise.resolve(3), {
      directory,
      now: () => (clock += 5000),
      wait: () => Promise.resolve(),
    });
    expect(blocked).toEqual({ acquired: false });
    release();
    await held;
  });
});
