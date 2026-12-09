import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

const origin = "http://example.com";

function seed(cookie?: string) {
  return exports.default.fetch(`${origin}/development/seed`, {
    method: "POST",
    redirect: "manual",
    headers: {
      Origin: origin,
      ...(cookie === undefined ? {} : { Cookie: cookie }),
    },
  });
}

function inboxCount(ownerId: string): Promise<number> {
  return runInDurableObject(
    environment.OWNER_STORE.getByName(ownerId),
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>(
          "SELECT COUNT(*) AS total FROM tasks WHERE status = 'inbox'",
        )
        .one().total,
  );
}

test("seeding adds 25 tasks to the signed-in person only, every time", async () => {
  const person = await createSignedInPerson();
  const other = await createSignedInPerson();
  const response = await seed(person.cookie);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    ownerId: person.ownerId,
    seeded: 25,
  });
  expect(await inboxCount(person.ownerId)).toBe(25);

  expect((await seed(person.cookie)).status).toBe(200);
  expect(await inboxCount(person.ownerId)).toBe(50);
  expect(await inboxCount(other.ownerId)).toBe(0);
});

test("without a session it goes to sign in", async () => {
  const response = await seed();
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe("/sign-in");
});

test("GET is 405 and allows POST", async () => {
  const response = await exports.default.fetch(`${origin}/development/seed`, {
    redirect: "manual",
  });
  expect(response.status).toBe(405);
  expect(response.headers.get("Allow")).toBe("POST");
});
