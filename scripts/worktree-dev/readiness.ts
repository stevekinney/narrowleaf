// Decides whether a checkout's route is really its own and whether its sign-in page answers
// (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
import { readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { sep } from "node:path";
import type { CheckoutIdentity } from "./checkout.ts";
import type { Route } from "./portless.ts";

export const signInTitle = "Sign in to Narrowleaf";
const probeTimeoutInMilliseconds = 5000;

export type Ownership =
  | { state: "none" }
  | { state: "owned"; route: Route }
  | { state: "unverifiable"; reason: string }
  | { state: "conflict"; reason: string };

type OwnershipInputs = {
  identity: CheckoutIdentity;
  routes: Route[];
  workingDirectoryOf: (pid: number) => string | null;
};

function isInside(directory: string, root: string): boolean {
  return directory === root || directory.startsWith(`${root}${sep}`);
}

/**
 * Which route, if any, belongs to this checkout. A route counts only when it points at the checkout's
 * own port and its process runs inside the checkout. A static alias or a process that can't be
 * inspected never establishes ownership.
 */
export function findOwnedRoute(inputs: OwnershipInputs): Ownership {
  const { identity, routes } = inputs;
  const onPort = routes.filter((route) => route.port === identity.ports.dev);
  if (onPort.length === 0) return { state: "none" };
  const owned: Route[] = [];
  for (const route of onPort) {
    const directory = inputs.workingDirectoryOf(route.pid);
    if (directory === null) {
      return {
        state: "unverifiable",
        reason: `Can't tell which checkout owns ${route.hostname}.`,
      };
    }
    if (!isInside(directory, identity.path)) {
      return {
        state: "conflict",
        reason: `${route.hostname} uses this checkout's port but runs from ${directory}.`,
      };
    }
    owned.push(route);
  }
  const [first] = owned;
  if (first === undefined || owned.length > 1) {
    return {
      state: "conflict",
      reason: "More than one route belongs to this checkout.",
    };
  }
  return { state: "owned", route: first };
}

export type Answer = {
  status: number;
  location?: string | undefined;
  body: string;
};
export type Fetcher = (
  url: string,
  authority: string | undefined,
) => Promise<Answer>;

/**
 * The cookie that stops the development user being adopted, so `/sign-in` renders for an anonymous
 * visitor instead of redirecting to the inbox. It must match `adoptionPausedCookieName` in
 * applications/web/application/library/session-cookie.ts; a test checks that it does.
 */
export const anonymousVisitorCookie = "development-adoption-paused=1";

/** An HTTPS GET as an anonymous visitor, with no redirects and certificate checks against the Portless authority. */
export const fetchWithAuthority: Fetcher = (url, authority) =>
  new Promise((resolve, reject) => {
    const request = httpsRequest(
      url,
      {
        method: "GET",
        ca: authority,
        headers: { Cookie: anonymousVisitorCookie },
        timeout: probeTimeoutInMilliseconds,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 0,
            location: response.headers.location,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    request.on("timeout", () => {
      request.destroy(new Error("The request timed out."));
    });
    request.on("error", reject);
    request.end();
  });

export type ProbeResult = { ok: true } | { ok: false; reason: string };

function titleOf(body: string): string | null {
  const match = /<title[^>]*>([^<]*)<\/title>/i.exec(body);
  return match?.[1]?.trim() ?? null;
}

/** Passes only for HTTP 200 and the sign-in title, with no redirect. */
export async function probeSignIn(
  origin: string,
  authority: string | undefined,
  fetcher: Fetcher = fetchWithAuthority,
): Promise<ProbeResult> {
  let answer: Answer;
  try {
    answer = await fetcher(new URL("/sign-in", origin).href, authority);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return { ok: false, reason: `GET /sign-in failed: ${message}.` };
  }
  if (answer.status >= 300 && answer.status < 400) {
    return {
      ok: false,
      reason: `GET /sign-in redirected to ${answer.location ?? "somewhere"}.`,
    };
  }
  if (answer.status !== 200) {
    return {
      ok: false,
      reason: `GET /sign-in answered ${String(answer.status)}, not 200.`,
    };
  }
  const title = titleOf(answer.body);
  if (title !== signInTitle) {
    return {
      ok: false,
      reason: `The page title was ${title === null ? "missing" : `"${title}"`}, not "${signInTitle}".`,
    };
  }
  return { ok: true };
}

export function readAuthority(path: string | null): string | undefined {
  if (path === null) return undefined;
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}
