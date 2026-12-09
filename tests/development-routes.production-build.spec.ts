import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { unguardedOrigin } from "./support/production-build.ts";

// A production build leaves the development routes out: every one of them is a 404.
test.use({ baseURL: unguardedOrigin });

const origin = { Origin: unguardedOrigin };

test("the development routes are 404, with no redirect followed", async ({
  request,
}) => {
  const post = { headers: origin, maxRedirects: 0 };
  const statuses = [
    (await request.get("/sign-in/development", { maxRedirects: 0 })).status(),
    (
      await request.post("/auth/development/finish", {
        ...post,
        form: { name: "dev-sam" },
      })
    ).status(),
    (await request.post("/auth/development/start", post)).status(),
    (await request.post("/development/seed", post)).status(),
    (await request.get("/development/seed", { maxRedirects: 0 })).status(),
    (await request.post("/development/remote-capture", post)).status(),
    (
      await request.get("/development/remote-capture", { maxRedirects: 0 })
    ).status(),
  ];
  expect(statuses).toEqual([404, 404, 404, 404, 404, 404, 404]);
});

test("the sign-in page is the not-found page", async ({ page }) => {
  await page.goto("/sign-in/development");
  await expect(page.locator("h1")).toContainText("We couldn't find that");
  await expectNoSeriousViolations(page);
});

test("signing out never sets the pause cookie", async ({ request }) => {
  const response = await request.post("/sign-out", {
    headers: origin,
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
  const cookies = response
    .headersArray()
    .filter((header) => header.name.toLowerCase() === "set-cookie");
  expect(
    cookies.some((header) =>
      header.value.includes("development-adoption-paused"),
    ),
  ).toBe(false);
});
