import { expect, type Page } from "@playwright/test";

/** Adds the sample tasks to the signed-in person's Inbox. Call it after `signInAs`. */
export async function seedInbox(
  page: Page,
): Promise<{ ownerId: string; seeded: number }> {
  const response = await page.request.post("/development/seed", {
    headers: { Origin: new URL(page.url()).origin },
  });
  expect(response.ok()).toBe(true);
  const body: unknown = await response.json();
  if (
    typeof body === "object" &&
    body !== null &&
    "ownerId" in body &&
    typeof body.ownerId === "string" &&
    "seeded" in body &&
    typeof body.seeded === "number"
  ) {
    return { ownerId: body.ownerId, seeded: body.seeded };
  }
  throw new Error("The seed route replied with something unexpected.");
}
