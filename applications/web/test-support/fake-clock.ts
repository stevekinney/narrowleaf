import type { Timers } from "../application/library/inbox-refresh.ts";

type Scheduled = { at: number; callback: () => void };

async function flushPromises(): Promise<void> {
  for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
}

/**
 * A clock that moves only when a test says so, with the timers the Inbox's refresh and socket take.
 * `advance` runs each timer that falls due, in order, letting promises settle after every one.
 */
export function createFakeClock() {
  let now = 0;
  let nextHandle = 1;
  const scheduled = new Map<number, Scheduled>();
  const timers: Timers = {
    set(callback, milliseconds) {
      const handle = nextHandle;
      nextHandle += 1;
      scheduled.set(handle, { at: now + milliseconds, callback });
      return {
        cancel: () => {
          scheduled.delete(handle);
        },
      };
    },
  };

  async function advance(milliseconds: number): Promise<void> {
    const target = now + milliseconds;
    for (;;) {
      const due = [...scheduled.entries()]
        .filter(([, timer]) => timer.at <= target)
        .sort(([, first], [, second]) => first.at - second.at)[0];
      if (due === undefined) break;
      const [handle, timer] = due;
      scheduled.delete(handle);
      now = Math.max(now, timer.at);
      timer.callback();
      await flushPromises();
    }
    now = target;
    await flushPromises();
  }

  /** Runs the next timer that is waiting, and returns how long the clock moved to reach it. */
  async function advanceToNext(): Promise<number> {
    const [first] = [...scheduled.values()].sort((a, b) => a.at - b.at);
    if (first === undefined) throw new Error("No timer is waiting.");
    const elapsed = Math.max(0, first.at - now);
    await advance(elapsed);
    return elapsed;
  }

  return {
    timers,
    advance,
    advanceToNext,
    flush: flushPromises,
    pending: () => scheduled.size,
    now: () => now,
  };
}
