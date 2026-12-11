import { data } from "react-router";

/** The Inbox's background read: `/inbox?live-refresh=1` (documentation/decisions/0036-refresh-the-open-inbox-after-remote-capture.md). */
export const liveRefreshParameter = "live-refresh";

/** Only chooses the response format. It never changes what the session may read. */
export function isLiveRefresh(request: Request): boolean {
  return new URL(request.url).searchParams.get(liveRefreshParameter) === "1";
}

export type LiveRefreshFailure =
  | { error: "session-ended" }
  | { error: "unavailable"; retryAfterSeconds: number | null };

/** A signed-out background read is data the page can act on, never a redirect that would navigate. */
export function sessionEndedData() {
  return data<LiveRefreshFailure>({ error: "session-ended" }, { status: 401 });
}

function retryAfterHeader(headers: unknown): string | null {
  if (headers instanceof Headers) return headers.get("Retry-After");
  if (typeof headers !== "object" || headers === null) return null;
  const value: unknown = Reflect.get(headers, "Retry-After");
  return typeof value === "string" ? value : null;
}

function thrownInit(
  thrown: unknown,
): { status: number; retryAfter: string | null } | null {
  if (thrown instanceof Response) {
    return {
      status: thrown.status,
      retryAfter: thrown.headers.get("Retry-After"),
    };
  }
  if (
    typeof thrown !== "object" ||
    thrown === null ||
    Reflect.get(thrown, "type") !== "DataWithResponseInit"
  ) {
    return null;
  }
  const init: unknown = Reflect.get(thrown, "init");
  if (typeof init !== "object" || init === null) return null;
  const status: unknown = Reflect.get(init, "status");
  if (typeof status !== "number") return null;
  return {
    status,
    retryAfter: retryAfterHeader(Reflect.get(init, "headers")),
  };
}

function retryAfterSeconds(header: string | null): number | null {
  const seconds = Number(header);
  return header !== null && Number.isFinite(seconds) && seconds > 0
    ? seconds
    : null;
}

/**
 * The classified failure `callDurableObject` threw, as non-destructive data: the page keeps what it
 * shows and decides when to try again. Anything that isn't a server failure is rethrown.
 */
export function unavailableData(thrown: unknown) {
  const init = thrownInit(thrown);
  if (init === null || init.status < 500) throw thrown;
  const seconds = retryAfterSeconds(init.retryAfter);
  return data<LiveRefreshFailure>(
    { error: "unavailable", retryAfterSeconds: seconds },
    seconds === null
      ? { status: 503 }
      : { status: 503, headers: { "Retry-After": String(seconds) } },
  );
}
