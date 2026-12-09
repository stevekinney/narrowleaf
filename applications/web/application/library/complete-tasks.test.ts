import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";
import { testContext } from "../../test-support/signed-in-person.ts";
import {
  completeTaskForFetcher,
  completeTasksForDocument,
} from "./complete-tasks.ts";

/** A person with one open task and a full write limit. */
async function limitedStore() {
  const store = environment.OWNER_STORE.getByName(crypto.randomUUID());
  const id = crypto.randomUUID();
  await runInDurableObject(store, (_instance, state) => {
    state.storage.sql.exec(
      "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, 'A task', 'inbox', ?, NULL, 1)",
      id,
      Date.now(),
    );
    state.storage.sql.exec(
      "INSERT OR REPLACE INTO write_limit (id, window_started_at, count) VALUES (1, ?, 120)",
      Date.now(),
    );
  });
  return { store, id };
}

function retryAfterOf(init: ResponseInit | null | undefined): string | null {
  return new Headers(init?.headers).get("Retry-After");
}

test("a fetcher's 429 carries Retry-After, the same seconds as its body", async () => {
  const { store, id } = await limitedStore();
  const result = await completeTaskForFetcher(
    testContext(),
    { user: store, method: "completeTask" },
    id,
  );
  expect(result.init?.status).toBe(429);
  const body: unknown = result.data;
  if (
    typeof body !== "object" ||
    body === null ||
    !("retryAfterSeconds" in body)
  ) {
    throw new Error("The body has no retryAfterSeconds.");
  }
  expect(body.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  expect(body.retryAfterSeconds).toBeLessThanOrEqual(60);
  expect(retryAfterOf(result.init)).toBe(String(body.retryAfterSeconds));
});

test("a document submit's 429 carries Retry-After too", async () => {
  const { store, id } = await limitedStore();
  const thrown = await completeTasksForDocument(
    testContext(),
    { user: store, method: "completeTask" },
    [id],
  ).catch((error: unknown) => error);
  expect(thrown).toMatchObject({
    init: {
      status: 429,
      headers: { "Retry-After": expect.stringMatching(/^\d+$/) as unknown },
    },
  });
});

async function storeWithAction() {
  const store = environment.OWNER_STORE.getByName(crypto.randomUUID());
  const id = crypto.randomUUID();
  await runInDurableObject(store, (_instance, state) => {
    state.storage.sql.exec(
      "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, 'Organize a meetup', 'inbox', ?, NULL, 1)",
      id,
      Date.now(),
    );
  });
  await store.clarifyCapture(id, "Email the venue");
  return { store, id };
}

test("a fetcher completes an action through the method it is given, and the same id as a task is a 404", async () => {
  const { store, id } = await storeWithAction();
  const asTask = await completeTaskForFetcher(
    testContext(),
    { user: store, method: "completeTask" },
    id,
  );
  expect(asTask.init?.status).toBe(404);
  const asAction = await completeTaskForFetcher(
    testContext(),
    { user: store, method: "completeNextAction" },
    id,
  );
  expect(asAction.init?.status).toBeUndefined();
  expect(asAction.data).toMatchObject({ ok: true, alreadyDone: false });
});
