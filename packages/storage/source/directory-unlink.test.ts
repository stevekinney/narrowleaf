import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

function freshDirectory() {
  return environment.DIRECTORY.getByName(crypto.randomUUID());
}

describe("unlinkIdentity", () => {
  it("removes the person's own identity and leaves the user", async () => {
    const directory = freshDirectory();
    await directory.linkIdentity("passkey", "abc", "user-1");
    await directory.linkIdentity("passkey", "def", "user-1");
    await directory.unlinkIdentity("passkey", "abc", "user-1");
    expect(await directory.findUser("passkey", "abc")).toBeNull();
    expect(await directory.findUser("passkey", "def")).toBe("user-1");
    expect(await directory.hasUser("user-1")).toBe(true);
  });

  it("leaves another person's identity alone", async () => {
    const directory = freshDirectory();
    await directory.linkIdentity("passkey", "abc", "user-1");
    await directory.unlinkIdentity("passkey", "abc", "user-2");
    expect(await directory.findUser("passkey", "abc")).toBe("user-1");
    const users = await runInDurableObject(directory, (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>("SELECT COUNT(*) AS total FROM users")
        .one(),
    );
    expect(users.total).toBe(1);
  });

  it("does nothing for an identity that isn't there", async () => {
    const directory = freshDirectory();
    await directory.unlinkIdentity("passkey", "missing", "user-1");
    expect(await directory.findUser("passkey", "missing")).toBeNull();
  });
});
