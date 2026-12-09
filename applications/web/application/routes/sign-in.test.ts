import { exports } from "cloudflare:workers";
import { describe, expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

function page(path: string, headers: Record<string, string> = {}) {
  return exports.default.fetch(`http://example.com${path}`, {
    redirect: "manual",
    headers,
  });
}

async function htmlOf(path: string): Promise<string> {
  const response = await page(path);
  expect(response.status).toBe(200);
  return await response.text();
}

describe("GET /sign-in, signed out", () => {
  test("renders the page with its title, one h1 and a disabled button", async () => {
    const html = await htmlOf("/sign-in");
    expect(html).toContain("<title>Sign in to Narrowleaf</title>");
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*disabled/);
    expect(html).toContain("Sign in with a passkey");
  });

  test("renders the No JavaScript notice and the style that hides the query notice", async () => {
    const html = await htmlOf("/sign-in?notice=signed-out");
    expect(html).toContain("<noscript>");
    expect(html).toContain("Passkeys need JavaScript");
    expect(html).toContain(
      '<style>[data-notice-source="query"] { display: none }</style>',
    );
  });

  test.each([
    ["signed-out", "You&#x27;re signed out"],
    ["session-ended", "Your session ended"],
  ])("renders the %s notice from the query", async (value, title) => {
    const html = await htmlOf(`/sign-in?notice=${value}`);
    expect(html).toContain('data-notice-source="query"');
    expect(html).toContain(title);
    expect(html).toContain('role="status"');
  });

  test("renders no query notice for another value or none", async () => {
    for (const path of ["/sign-in?notice=other", "/sign-in"]) {
      const html = await htmlOf(path);
      expect(html).not.toContain('<div data-notice-source="query"');
      expect(html).not.toContain("signed out");
    }
  });

  test("shows the return footnote only for a return path other than the Inbox", async () => {
    const note = "You&#x27;ll go back to the page you were on";
    expect(await htmlOf("/sign-in?return=%2Finbox%2Fdone")).toContain(note);
    for (const path of [
      "/sign-in",
      "/sign-in?return=%2F%2Fevil.com",
      "/sign-in?return=%2Finbox",
    ]) {
      expect(await htmlOf(path)).not.toContain(note);
    }
  });

  test("carries the return path onto the Create an account links", async () => {
    const html = await htmlOf("/sign-in?return=%2Finbox%2Fdone");
    expect(html).toContain('href="/create-account?return=%2Finbox%2Fdone"');
    expect(await htmlOf("/sign-in")).toContain('href="/create-account"');
  });
});

describe("GET /sign-in, signed in", () => {
  async function redirectFor(path: string) {
    const { cookie } = await createSignedInPerson();
    return await page(path, { Cookie: cookie });
  }

  test.each([
    ["/sign-in", "/inbox"],
    ["/sign-in?return=%2Finbox%2Fdone", "/inbox/done"],
    ["/sign-in?return=%2F%2Fevil.com", "/inbox"],
  ])("%s goes to %s", async (path, location) => {
    const response = await redirectFor(path);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(location);
  });
});
