import type { Page } from "@playwright/test";

/**
 * Signs in through the development form and waits to leave it. It asserts nothing about the
 * destination: `/inbox` is the 404 page until the Inbox issue lands.
 */
export async function signInAs(page: Page, name: string): Promise<void> {
  await page.goto("/sign-in/development");
  await page.locator('form[data-hydrated="true"]').waitFor();
  await page.getByLabel("Name").fill(name);
  const finished = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/auth/development/finish" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: /^Sign in/ }).click();
  await finished;
  await page.waitForURL((url) => url.pathname !== "/sign-in/development");
}
