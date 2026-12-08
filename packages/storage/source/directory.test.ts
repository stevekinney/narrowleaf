import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

function freshDirectory() {
  return environment.DIRECTORY.getByName(crypto.randomUUID());
}

async function count(
  directory: ReturnType<typeof freshDirectory>,
  table: string,
): Promise<number> {
  return runInDurableObject(
    directory,
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>(`SELECT COUNT(*) AS total FROM ${table}`)
        .one().total,
  );
}

describe("Directory", () => {
  it("knows nobody on a new object", async () => {
    const directory = freshDirectory();
    expect(await directory.findUser("passkey", "abc")).toBeNull();
    expect(await directory.hasUser("user-1")).toBe(false);
  });

  it("links an identity and creates the user", async () => {
    const directory = freshDirectory();
    expect(await directory.linkIdentity("passkey", "abc", "user-1")).toEqual({
      ok: true,
    });
    expect(await directory.findUser("passkey", "abc")).toBe("user-1");
    expect(await directory.hasUser("user-1")).toBe(true);
    expect(await count(directory, "users")).toBe(1);
  });

  it("refuses an identity that belongs to someone else", async () => {
    const directory = freshDirectory();
    await directory.linkIdentity("passkey", "abc", "user-1");
    expect(await directory.linkIdentity("passkey", "abc", "user-2")).toEqual({
      error: "identity_taken",
    });
    expect(await directory.hasUser("user-2")).toBe(false);
    expect(await directory.findUser("passkey", "abc")).toBe("user-1");
  });

  it("links the same identity to the same user again without a duplicate", async () => {
    const directory = freshDirectory();
    await directory.linkIdentity("passkey", "abc", "user-1");
    expect(await directory.linkIdentity("passkey", "abc", "user-1")).toEqual({
      ok: true,
    });
    expect(await count(directory, "users")).toBe(1);
    expect(await count(directory, "identities")).toBe(1);
  });
});
