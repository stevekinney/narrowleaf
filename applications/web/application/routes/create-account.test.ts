import { exports } from "cloudflare:workers";
import { describe, expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

function page(path: string, headers: Record<string, string> = {}) {
  return exports.default.fetch(`http://example.com${path}`, {
    redirect: "manual",
    headers,
  });
}

describe("GET /create-account, signed out", () => {
  test("renders the page with its title and one h1, and no hydration flag", async () => {
    const response = await page("/create-account");
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("<title>Create a Narrowleaf account</title>");
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).not.toContain("data-hydrated");
  });

  test("renders the no-JavaScript notice and a disabled button", async () => {
    const html = await (await page("/create-account")).text();
    expect(html).toContain("<noscript>");
    expect(html).toContain("Passkeys need JavaScript");
    expect(html).toMatch(/<button[^>]*disabled/);
  });

  test("carries the return path onto the Sign in links", async () => {
    const html = await (
      await page("/create-account?return=%2Finbox%2Fdone")
    ).text();
    expect(html).toContain('href="/sign-in?return=%2Finbox%2Fdone"');
    const plain = await (await page("/create-account")).text();
    expect(plain).toContain('href="/sign-in"');
  });
});

describe("GET /create-account, signed in", () => {
  async function redirectFor(path: string) {
    const { cookie } = await createSignedInPerson();
    return await page(path, { Cookie: cookie });
  }

  test("goes to the Inbox", async () => {
    const response = await redirectFor("/create-account");
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/inbox");
  });

  test("keeps a safe return path", async () => {
    const response = await redirectFor(
      "/create-account?return=%2Finbox%2Fdone",
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/inbox/done");
  });

  test("drops a foreign return path", async () => {
    const response = await redirectFor("/create-account?return=%2F%2Fevil.com");
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/inbox");
  });
});
