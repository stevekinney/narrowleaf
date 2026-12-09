import { describe, expect, it, vi } from "vitest";
import {
  formatResult,
  readBaseUrl,
  runChecks,
  type CheckResult,
} from "./check-production.ts";

const baseUrl = "https://narrowleaf.example.workers.dev";

type Answer = () => Response;

const redirect =
  (location: string): Answer =>
  () =>
    new Response(null, { status: 303, headers: { location } });

const signInPage: Answer = () =>
  new Response('<main><h1 class="x"><span>Sign</span> in</h1></main>', {
    status: 200,
    headers: { "cf-ray": "abc123-CMH" },
  });

const html =
  (status: number, body: string): Answer =>
  () =>
    new Response(body, { status });

/** The answers a healthy production Worker gives, keyed by `METHOD path`. */
function healthy(): Record<string, Answer> {
  return {
    "GET /": redirect("/sign-in"),
    "GET /sign-in": signInPage,
    "GET /sign-in/development": html(404, "Not found"),
    "POST /development/seed": html(404, "Not found"),
    "GET /inbox": redirect("/sign-in?return=%2Finbox"),
    "POST /inbox": html(
      403,
      "<h1>That request didn&#x27;t come from Narrowleaf</h1>",
    ),
    "GET /no-such-page": html(404, "<h1>We couldn&#39;t find that</h1>"),
  };
}

function stubFetch(answers: Record<string, Answer>) {
  const requests: { key: string; init: RequestInit | undefined }[] = [];
  const fetchImplementation: typeof fetch = (input, init) => {
    const url = new URL(new Request(input).url);
    const key = `${init?.method ?? "GET"} ${url.pathname}`;
    requests.push({ key, init });
    const answer = answers[key];
    if (answer === undefined) throw new Error(`Unexpected request ${key}`);
    return Promise.resolve(answer());
  };
  return { requests, fetchImplementation };
}

async function run(overrides: Record<string, Answer> = {}) {
  const { requests, fetchImplementation } = stubFetch({
    ...healthy(),
    ...overrides,
  });
  const results = await runChecks(baseUrl, fetchImplementation);
  return { results, requests };
}

const failedNumbers = (results: CheckResult[]) =>
  results.filter((result) => !result.passed).map((result) => result.number);

describe("runChecks", () => {
  it("passes all seven checks against a healthy Worker", async () => {
    const { results, requests } = await run();
    expect(results.map((result) => result.number)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(failedNumbers(results)).toEqual([]);
    expect(results[6]?.detail).toBe("abc123-CMH");
    for (const { init } of requests) {
      expect(init?.redirect).toBe("manual");
      expect(new Headers(init?.headers).has("Cookie")).toBe(false);
    }
  });

  it("sends a foreign Origin only on check 5, and the Worker's own on the seed post", async () => {
    const { requests } = await run();
    const origins = requests.map(({ key, init }) => [
      key,
      new Headers(init?.headers).get("Origin"),
    ]);
    expect(origins).toContainEqual(["POST /inbox", "https://example.com"]);
    expect(origins).toContainEqual(["POST /development/seed", baseUrl]);
    expect(origins.filter(([, origin]) => origin !== null)).toHaveLength(2);
  });

  it("fails only check 1 when / doesn't go to /sign-in", async () => {
    const { results } = await run({ "GET /": redirect("/inbox") });
    expect(failedNumbers(results)).toEqual([1]);
  });

  it("fails only check 1 when / answers 200 instead of redirecting", async () => {
    const { results } = await run({ "GET /": html(200, "hello") });
    expect(failedNumbers(results)).toEqual([1]);
  });

  it("compares an absolute Location by its path", async () => {
    const { results } = await run({
      "GET /": redirect(`${baseUrl}/sign-in`),
    });
    expect(failedNumbers(results)).toEqual([]);
  });

  it("fails only check 2 when the h1 is wrong", async () => {
    const { results } = await run({
      "GET /sign-in": () =>
        new Response("<h1>Welcome</h1>", {
          status: 200,
          headers: { "cf-ray": "abc123-CMH" },
        }),
    });
    expect(failedNumbers(results)).toEqual([2]);
  });

  it("fails only check 2 when a cookie lacks the __Host- prefix", async () => {
    const { results } = await run({
      "GET /sign-in": () => {
        const headers = new Headers({ "cf-ray": "abc123-CMH" });
        headers.append("Set-Cookie", "session=x; Path=/");
        return new Response("<h1>Sign in</h1>", { status: 200, headers });
      },
    });
    expect(failedNumbers(results)).toEqual([2]);
    expect(results[1]?.detail).toContain("session");
  });

  it("passes check 2 when every cookie it sets starts with __Host-", async () => {
    const { results } = await run({
      "GET /sign-in": () => {
        const headers = new Headers({ "cf-ray": "abc123-CMH" });
        headers.append("Set-Cookie", "__Host-flash=x; Path=/; Secure");
        return new Response("<h1>Sign in</h1>", { status: 200, headers });
      },
    });
    expect(failedNumbers(results)).toEqual([]);
  });

  it("fails only check 3 when the development sign-in page exists", async () => {
    const { results } = await run({
      "GET /sign-in/development": html(200, "dev"),
    });
    expect(failedNumbers(results)).toEqual([3]);
  });

  it("fails only check 3 when the seed route does something", async () => {
    const { results } = await run({
      "POST /development/seed": html(200, "{}"),
    });
    expect(failedNumbers(results)).toEqual([3]);
  });

  it("fails only check 4 when /inbox redirects somewhere else", async () => {
    const { results } = await run({ "GET /inbox": redirect("/sign-in") });
    expect(failedNumbers(results)).toEqual([4]);
  });

  it("fails only check 5 when a foreign origin gets through", async () => {
    const { results } = await run({ "POST /inbox": html(200, "ok") });
    expect(failedNumbers(results)).toEqual([5]);
  });

  it("fails only check 5 when the 403 has the wrong body", async () => {
    const { results } = await run({ "POST /inbox": html(403, "Forbidden") });
    expect(failedNumbers(results)).toEqual([5]);
  });

  it("fails only check 6 when the unknown page isn't the not-found page", async () => {
    const { results } = await run({
      "GET /no-such-page": html(404, "plain"),
    });
    expect(failedNumbers(results)).toEqual([6]);
  });

  it("fails only check 7 when the response has no cf-ray", async () => {
    const { results } = await run({
      "GET /sign-in": html(200, "<h1>Sign in</h1>"),
    });
    expect(failedNumbers(results)).toEqual([7]);
  });

  it("fails one check on a network error and still runs the others", async () => {
    const { results } = await run({
      "GET /inbox": () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(failedNumbers(results)).toEqual([4]);
    expect(results[3]?.detail).toBe("fetch failed");
  });
});

describe("readBaseUrl", () => {
  it("skips a literal -- and strips trailing slashes", () => {
    expect(readBaseUrl(["--", "https://x.workers.dev/"])).toBe(
      "https://x.workers.dev",
    );
  });

  it("throws when there is no URL", () => {
    expect(() => readBaseUrl([])).toThrow("Usage:");
  });

  it("throws for a URL that isn't https", () => {
    expect(() => readBaseUrl(["http://x.workers.dev"])).toThrow("Usage:");
  });
});

describe("formatResult", () => {
  it("formats a pass and a fail", () => {
    expect(
      formatResult({ number: 3, name: "routes", passed: true, detail: "" }),
    ).toBe("PASS 3 routes");
    expect(
      formatResult({
        number: 3,
        name: "routes",
        passed: false,
        detail: "expected status 404, got status 200",
      }),
    ).toBe("FAIL 3 routes: expected status 404, got status 200");
  });
});

describe("importing the module", () => {
  it("doesn't run the checks", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const exitSpy = vi.spyOn(process, "exit");
    vi.resetModules();
    try {
      await import("./check-production.ts");
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(exitSpy).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });
});
