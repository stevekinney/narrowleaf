import { expect, test } from "@playwright/test";
import { unguardedOrigin } from "./support/production-build.ts";

// A production build leaves the development routes out: every one of them is a 404.
test.use({ baseURL: unguardedOrigin });

const origin = { Origin: unguardedOrigin };

test("the development routes are 404", async ({ request }) => {
  expect((await request.get("/sign-in/development")).status()).toBe(404);
  expect(
    (
      await request.post("/auth/development/finish", {
        headers: origin,
        form: { name: "dev-sam" },
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await request.post("/auth/development/start", { headers: origin })
    ).status(),
  ).toBe(404);
  expect(
    (await request.post("/development/seed", { headers: origin })).status(),
  ).toBe(404);
  expect((await request.get("/development/seed")).status()).toBe(404);
});

test("the sign-in page is the not-found page", async ({ page }) => {
  await page.goto("/sign-in/development");
  await expect(page.locator("h1")).toContainText("We couldn't find that");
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
