// Signed-out smoke check for the deployed Worker: seven requests with no cookie, run as
// `pnpm run check:production -- https://narrowleaf.<subdomain>.workers.dev`
// (documentation/steel-thread-contract.md, "Production checks").
import { fileURLToPath } from "node:url";

export type CheckResult = {
  number: number;
  name: string;
  passed: boolean;
  detail: string;
};

type Outcome = { passed: boolean; detail: string };

type Requester = (path: string, init?: RequestInit) => Promise<Response>;

/** What one check hands to a later one: the Ray ID that check 2's response carried. */
type Shared = { cfRay: string | null | undefined };

type CheckDefinition = {
  number: number;
  name: string;
  run: (request: Requester, shared: Shared) => Promise<Outcome>;
};

export const usage =
  "Usage: pnpm run check:production -- https://narrowleaf.<subdomain>.workers.dev";

const redirectStatuses = new Set([301, 302, 303, 307, 308]);

/** The first argument that isn't a literal `--`, as an `https://` URL without trailing slashes. */
export function readBaseUrl(argv: string[]): string {
  const candidate = argv.find((argument) => argument !== "--");
  if (candidate === undefined || !candidate.startsWith("https://")) {
    throw new Error(usage);
  }
  return candidate.replace(/\/+$/, "");
}

function pass(detail = ""): Outcome {
  return { passed: true, detail };
}

function fail(expected: string, actual: string): Outcome {
  return { passed: false, detail: `expected ${expected}, got ${actual}` };
}

/** Undoes the escapes React puts in server-rendered text. */
export function decodeText(text: string): string {
  return text
    .replaceAll("&#x27;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

/** The text of the first `h1`, with tags stripped and the escapes undone, or `null`. */
export function readHeading(html: string): string | null {
  const match = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html);
  if (match?.[1] === undefined) return null;
  return decodeText(match[1].replace(/<[^>]*>/g, "")).trim();
}

/** `pathname + search` of a redirect's `Location`, or `null` when the response isn't a redirect. */
function redirectTarget(response: Response, baseUrl: string): string | null {
  const location = response.headers.get("location");
  if (!redirectStatuses.has(response.status) || location === null) return null;
  const target = new URL(location, baseUrl);
  return target.pathname + target.search;
}

function describeResponse(response: Response, baseUrl: string): string {
  const target = redirectTarget(response, baseUrl);
  return target === null
    ? `status ${String(response.status)}`
    : `a redirect to ${target}`;
}

/** A check that `path` redirects to `expected` (its `pathname + search`). */
function redirectCheck(
  baseUrl: string,
  path: string,
  expected: string,
): CheckDefinition["run"] {
  return async (request) => {
    const response = await request(path);
    if (redirectTarget(response, baseUrl) === expected) return pass();
    return fail(
      `a redirect to ${expected}`,
      describeResponse(response, baseUrl),
    );
  };
}

async function expectStatus(
  response: Response,
  expected: number,
): Promise<Outcome | null> {
  if (response.status === expected) return null;
  await response.body?.cancel();
  return fail(
    `status ${String(expected)}`,
    `status ${String(response.status)}`,
  );
}

async function expectBodyIncludes(
  response: Response,
  status: number,
  text: string,
): Promise<Outcome> {
  const wrongStatus = await expectStatus(response, status);
  if (wrongStatus !== null) return wrongStatus;
  const body = decodeText(await response.text());
  return body.includes(text)
    ? pass()
    : fail(`a body that includes "${text}"`, "a body without it");
}

async function checkSignInPage(
  request: Requester,
  shared: Shared,
): Promise<Outcome> {
  const response = await request("/sign-in");
  shared.cfRay = response.headers.get("cf-ray");
  const wrongStatus = await expectStatus(response, 200);
  if (wrongStatus !== null) return wrongStatus;
  const heading = readHeading(await response.text());
  if (heading !== "Sign in") {
    return fail(
      'an h1 of "Sign in"',
      heading === null ? "no h1" : `"${heading}"`,
    );
  }
  const names = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split("=")[0] ?? "");
  const unprefixed = names.filter((name) => !name.startsWith("__Host-"));
  if (unprefixed.length > 0) {
    return fail(
      "every cookie name to start with __Host-",
      `the cookie ${unprefixed.join(", ")}`,
    );
  }
  return pass();
}

async function checkDevelopmentRoutes(
  request: Requester,
  baseUrl: string,
): Promise<Outcome> {
  const page = await request("/sign-in/development");
  if (page.status !== 404) {
    return fail(
      "GET /sign-in/development to be status 404",
      `status ${String(page.status)}`,
    );
  }
  const seed = await request("/development/seed", {
    method: "POST",
    headers: { Origin: baseUrl },
  });
  if (seed.status !== 404) {
    return fail(
      "POST /development/seed to be status 404",
      `status ${String(seed.status)}`,
    );
  }
  return pass();
}

async function checkForeignOrigin(request: Requester): Promise<Outcome> {
  const response = await request("/inbox", {
    method: "POST",
    headers: { Origin: "https://example.com" },
  });
  return await expectBodyIncludes(
    response,
    403,
    "That request didn't come from Narrowleaf",
  );
}

async function checkNotFound(request: Requester): Promise<Outcome> {
  const response = await request("/no-such-page");
  return await expectBodyIncludes(response, 404, "We couldn't find that");
}

function checkRayHeader(shared: Shared): Promise<Outcome> {
  const { cfRay } = shared;
  if (cfRay === undefined) {
    return Promise.resolve(fail("a cf-ray header", "no response from check 2"));
  }
  if (cfRay === null || cfRay === "") {
    return Promise.resolve(fail("a cf-ray header", "none"));
  }
  return Promise.resolve(pass(cfRay));
}

function definitionsFor(baseUrl: string): CheckDefinition[] {
  return [
    {
      number: 1,
      name: "GET / redirects to /sign-in",
      run: redirectCheck(baseUrl, "/", "/sign-in"),
    },
    {
      number: 2,
      name: "GET /sign-in is 200 with an h1 of Sign in and only __Host- cookies",
      run: (request, shared) => checkSignInPage(request, shared),
    },
    {
      number: 3,
      name: "development routes are 404",
      run: (request) => checkDevelopmentRoutes(request, baseUrl),
    },
    {
      number: 4,
      name: "GET /inbox redirects to /sign-in?return=%2Finbox",
      run: redirectCheck(baseUrl, "/inbox", "/sign-in?return=%2Finbox"),
    },
    {
      number: 5,
      name: "POST /inbox from a foreign origin is 403",
      run: (request) => checkForeignOrigin(request),
    },
    {
      number: 6,
      name: "GET /no-such-page is 404 with the not-found page",
      run: (request) => checkNotFound(request),
    },
    {
      number: 7,
      name: "cf-ray",
      run: (_request, shared) => checkRayHeader(shared),
    },
  ];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Runs the seven checks in order. A request that throws fails only its own check. */
export async function runChecks(
  baseUrl: string,
  fetchImplementation: typeof fetch,
): Promise<CheckResult[]> {
  const request: Requester = (path, init) =>
    fetchImplementation(`${baseUrl}${path}`, {
      ...init,
      redirect: "manual",
    });
  const shared: Shared = { cfRay: undefined };
  const results: CheckResult[] = [];
  for (const { number, name, run } of definitionsFor(baseUrl)) {
    try {
      const outcome = await run(request, shared);
      results.push({ number, name, ...outcome });
    } catch (error) {
      results.push({
        number,
        name,
        passed: false,
        detail: errorMessage(error),
      });
    }
  }
  return results;
}

export function formatResult(result: CheckResult): string {
  const { number, name, passed, detail } = result;
  if (passed) {
    return detail === ""
      ? `PASS ${String(number)} ${name}`
      : `PASS ${String(number)} ${name} ${detail}`;
  }
  return `FAIL ${String(number)} ${name}: ${detail}`;
}

async function main(): Promise<void> {
  let baseUrl: string;
  try {
    baseUrl = readBaseUrl(process.argv.slice(2));
  } catch {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const results = await runChecks(baseUrl, fetch);
  for (const result of results) console.log(formatResult(result));
  const passed = results.filter((result) => result.passed).length;
  console.log(`${String(passed)} of ${String(results.length)} checks passed`);
  process.exitCode = passed === results.length ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
