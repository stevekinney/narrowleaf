import { exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

function home(headers: Record<string, string> = {}) {
  return exports.default.fetch("http://example.com/", {
    redirect: "manual",
    headers,
  });
}

test("a signed-out visitor is sent to sign in", async () => {
  const response = await home();
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe("/sign-in");
});

test("a signed-in person is sent to the Inbox", async () => {
  const { cookie } = await createSignedInPerson();
  const response = await home({ Cookie: cookie });
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe("/inbox");
});
