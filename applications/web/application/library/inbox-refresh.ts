/**
 * Reading the Inbox again after the socket says the version moved
 * (documentation/decisions/0036-refresh-the-open-inbox-after-remote-capture.md). It knows nothing
 * about React, the socket or `fetch`: the read and the clock come in, so tests drive it with a
 * fake clock.
 */

/** What one background read came back with. */
export type RefreshResult =
  | { kind: "data"; version: number }
  | { kind: "unavailable"; retryAfterSeconds: number | null }
  | { kind: "session-ended" };

/** What `Timers.set` returns; calling `cancel` stops the timer. Opaque so a test clock needs no real timer. */
export type TimerHandle = { readonly cancel: () => void };

export type Timers = {
  set: (callback: () => void, milliseconds: number) => TimerHandle;
};

export const browserTimers: Timers = {
  set: (callback, milliseconds) => {
    const id = setTimeout(callback, milliseconds);
    return {
      cancel: () => {
        clearTimeout(id);
      },
    };
  },
};

/** The wait after the first and after the second failed read, before the next automatic try. */
export const retryDelaysMilliseconds = [1000, 2000] as const;

export type InboxRefreshOptions = {
  /** One background read of the Inbox through its normal route. */
  read: () => Promise<RefreshResult>;
  /** The version the page rendered with. */
  renderedVersion: number;
  onFailureChange: (failed: boolean) => void;
  onSessionEnded: () => void;
  timers?: Timers;
};

export type InboxRefresh = {
  /** A version the socket reported; a version the page already has does nothing. */
  notify: (version: number) => void;
  /** The newest version the page has, rendered or staged. Never lowers it. */
  setKnownVersion: (version: number) => void;
  /** Reads once whatever the versions say, such as when the socket's session may have ended. */
  check: () => void;
  /** The manual "Try again": the same read, with no automatic retries after it. */
  retry: () => void;
  stop: () => void;
};

/** The wait before the next automatic try, or `null` once the automatic tries are used up. */
function nextDelay(failures: number, retryAfterSeconds: number | null) {
  const base = retryDelaysMilliseconds[failures - 1];
  if (base === undefined) return null;
  // A longer Retry-After wins; a shorter one never speeds the retry up.
  return Math.max(base, (retryAfterSeconds ?? 0) * 1000);
}

const lostRead: RefreshResult = {
  kind: "unavailable",
  retryAfterSeconds: null,
};

class Controller implements InboxRefresh {
  private readonly timers: Timers;
  private known: number;
  private pending: number;
  private running = false;
  private stopped = false;
  private failures = 0;
  private waiting: TimerHandle | null = null;
  private failed = false;
  /** A read that was asked for with no newer version behind it keeps being asked for when it fails. */
  private forced = false;

  private readonly options: InboxRefreshOptions;

  constructor(options: InboxRefreshOptions) {
    this.options = options;
    this.timers = options.timers ?? browserTimers;
    this.known = options.renderedVersion;
    this.pending = options.renderedVersion;
  }

  notify = (version: number): void => {
    this.pending = Math.max(this.pending, version);
    if (this.failed) return;
    this.run(false);
  };

  setKnownVersion = (version: number): void => {
    this.known = Math.max(this.known, version);
    this.pending = Math.max(this.pending, this.known);
    // What arrived by another route, such as a save the person made, ended the wait.
    if (this.pending <= this.known && !this.running) {
      this.cancelWait();
      this.failures = 0;
      this.forced = false;
      this.setFailed(false);
    }
  };

  check = (): void => {
    if (!this.failed) this.run(true);
  };

  retry = (): void => {
    this.cancelWait();
    this.failures = retryDelaysMilliseconds.length;
    this.setFailed(false);
    this.run(true);
  };

  stop = (): void => {
    this.stopped = true;
    this.cancelWait();
  };

  private setFailed(next: boolean): void {
    if (this.failed === next) return;
    this.failed = next;
    this.options.onFailureChange(next);
  }

  private cancelWait(): void {
    if (this.waiting === null) return;
    this.waiting.cancel();
    this.waiting = null;
  }

  private afterFailure(retryAfterSeconds: number | null): void {
    this.failures += 1;
    const delay = nextDelay(this.failures, retryAfterSeconds);
    if (delay === null) {
      this.setFailed(true);
      return;
    }
    this.waiting = this.timers.set(() => {
      this.waiting = null;
      this.run(this.forced);
    }, delay);
  }

  private afterRead(result: RefreshResult): void {
    if (result.kind === "session-ended") {
      this.stopped = true;
      this.cancelWait();
      this.options.onSessionEnded();
      return;
    }
    if (result.kind === "unavailable") {
      this.afterFailure(result.retryAfterSeconds);
      return;
    }
    this.known = Math.max(this.known, result.version);
    this.failures = 0;
    this.forced = false;
    this.setFailed(false);
    if (this.pending > this.known) this.run(false);
  }

  private run(force: boolean): void {
    if (this.stopped || this.running || this.waiting !== null) return;
    if (!force && this.pending <= this.known) return;
    if (force) this.forced = true;
    this.running = true;
    void Promise.resolve()
      .then(this.options.read)
      .catch(() => lostRead)
      .then((result) => {
        this.running = false;
        if (!this.stopped) this.afterRead(result);
      });
  }
}

export function createInboxRefresh(options: InboxRefreshOptions): InboxRefresh {
  return new Controller(options);
}
