import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

function freshDirectory() {
  return environment.DIRECTORY.getByName(crypto.randomUUID());
}

type Directory = ReturnType<typeof freshDirectory>;

async function newAttempt(directory: Directory, purpose = "sign-up" as const) {
  return directory.createAttempt({
    provider: "passkey",
    purpose,
    challenge: "challenge-1",
    details: { userId: "user-1", displayName: "Alex" },
  });
}

function rowOf(directory: Directory, attemptId: string) {
  return runInDurableObject(
    directory,
    (_instance, state) =>
      state.storage.sql
        .exec<{
          finish_tries: number;
          used_at: number | null;
        }>(
          "SELECT finish_tries, used_at FROM sign_in_attempts WHERE id = ?",
          attemptId,
        )
        .toArray()[0],
  );
}

function setColumn(
  directory: Directory,
  attemptId: string,
  assignment: {
    column: "expires_at" | "details" | "finish_tries";
    value: number | string;
  },
) {
  return runInDurableObject(directory, (_instance, state) => {
    state.storage.sql.exec(
      `UPDATE sign_in_attempts SET ${assignment.column} = ? WHERE id = ?`,
      assignment.value,
      attemptId,
    );
  });
}

describe("Directory attempts", () => {
  it("creates an attempt that lasts ten minutes", async () => {
    const directory = freshDirectory();
    const before = Date.now();
    const { attemptId, expiresAt } = await newAttempt(directory);
    expect(attemptId).toMatch(/^[0-9a-f-]{36}$/);
    expect(expiresAt).toBeGreaterThanOrEqual(before + 600_000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 600_000);
  });

  it("takes an attempt, parses its details and counts a try", async () => {
    const directory = freshDirectory();
    const { attemptId } = await newAttempt(directory);
    const taken = await directory.takeAttempt(attemptId);
    expect(taken).toEqual({
      challenge: "challenge-1",
      purpose: "sign-up",
      details: { userId: "user-1", displayName: "Alex" },
    });
    expect((await rowOf(directory, attemptId))?.finish_tries).toBe(1);
  });

  it("says an unknown id is missing and creates nothing", async () => {
    const directory = freshDirectory();
    const missing = crypto.randomUUID();
    expect(await directory.takeAttempt(missing)).toEqual({
      error: "attempt_missing",
    });
    expect(await rowOf(directory, missing)).toBeUndefined();
  });

  it("says a used attempt is missing and still counts the try", async () => {
    const directory = freshDirectory();
    const { attemptId } = await newAttempt(directory);
    await directory.markAttemptUsed(attemptId);
    expect(await directory.takeAttempt(attemptId)).toEqual({
      error: "attempt_missing",
    });
    const row = await rowOf(directory, attemptId);
    expect(row?.finish_tries).toBe(1);
    expect(row?.used_at).not.toBeNull();
  });

  it("expires an attempt at exactly its expiry time", async () => {
    const directory = freshDirectory();
    const { attemptId } = await newAttempt(directory);
    await setColumn(directory, attemptId, {
      column: "expires_at",
      value: Date.now(),
    });
    expect(await directory.takeAttempt(attemptId)).toEqual({
      error: "attempt_expired",
    });
  });

  it("limits an attempt to five tries, and the limit still counts", async () => {
    const directory = freshDirectory();
    const { attemptId } = await newAttempt(directory);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect(await directory.takeAttempt(attemptId)).toHaveProperty(
        "challenge",
      );
    }
    expect(await directory.takeAttempt(attemptId)).toEqual({
      error: "rate_limited",
    });
    expect(await directory.takeAttempt(attemptId)).toEqual({
      error: "rate_limited",
    });
    expect((await rowOf(directory, attemptId))?.finish_tries).toBe(7);
  });

  it("says a used attempt on its sixth call is missing, not rate limited", async () => {
    const directory = freshDirectory();
    const { attemptId } = await newAttempt(directory);
    await setColumn(directory, attemptId, { column: "finish_tries", value: 5 });
    await directory.markAttemptUsed(attemptId);
    expect(await directory.takeAttempt(attemptId)).toEqual({
      error: "attempt_missing",
    });
  });

  it("deletes an attempt whose details are malformed and calls it missing", async () => {
    const directory = freshDirectory();
    const { attemptId } = await newAttempt(directory);
    await setColumn(directory, attemptId, {
      column: "details",
      value: "{not json",
    });
    expect(await directory.takeAttempt(attemptId)).toEqual({
      error: "attempt_missing",
    });
    expect(await rowOf(directory, attemptId)).toBeUndefined();
  });

  it("returns details as an object, and keeps sign-in's empty", async () => {
    const directory = freshDirectory();
    const { attemptId } = await directory.createAttempt({
      provider: "passkey",
      purpose: "sign-in",
      challenge: "c",
      details: {},
    });
    const taken = await directory.takeAttempt(attemptId);
    expect(taken).toEqual({ challenge: "c", purpose: "sign-in", details: {} });
  });

  it("marks an attempt used once", async () => {
    const directory = freshDirectory();
    const { attemptId } = await newAttempt(directory);
    expect(await directory.markAttemptUsed(attemptId)).toBe(true);
    const first = (await rowOf(directory, attemptId))?.used_at;
    expect(await directory.markAttemptUsed(attemptId)).toBe(false);
    expect((await rowOf(directory, attemptId))?.used_at).toBe(first);
    expect(await directory.markAttemptUsed("no-such-attempt")).toBe(false);
  });
});
