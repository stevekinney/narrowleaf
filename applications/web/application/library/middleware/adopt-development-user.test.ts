import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { RouterContextProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { completeSignIn } from "../authentication/sign-in.ts";
import { developmentProvider } from "../authentication/providers/development.ts";
import { cloudflareContext, requestIdContext } from "../context.ts";
import { adoptDevelopmentUser } from "./adopt-development-user.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

const freshName = () => `dev-adopt-${crypto.randomUUID()}`;

function contextWith(developmentUser: string | undefined) {
  const context = new RouterContextProvider();
  context.set(cloudflareContext, {
    environment: {
      ...environment,
      ...(developmentUser === undefined
        ? {}
        : { NARROWLEAF_DEV_USER: developmentUser }),
    },
    executionContext: {
      waitUntil() {},
      passThroughOnException() {},
    } as unknown as ExecutionContext,
  });
  context.set(requestIdContext, "test");
  return context;
}

const directory = () => environment.DIRECTORY.getByName("directory");

function profileOf(userId: string) {
  return runInDurableObject(
    environment.OWNER_STORE.getByName(userId),
    (instance) => instance.getProfile(),
  );
}

test("in this project import.meta.env.DEV is true", () => {
  expect(import.meta.env.DEV).toBe(true);
});

describe("adoption", () => {
  test("adopts the development user on localhost, as UTC, every time", async () => {
    const name = freshName();
    const request = new Request("http://localhost/");
    const first = await adoptDevelopmentUser(contextWith(name), request);
    expect(first?.ownerId).toBeTruthy();
    expect(await profileOf(first?.ownerId ?? "")).toMatchObject({
      displayName: name,
      timeZone: "UTC",
    });
    const second = await adoptDevelopmentUser(contextWith(name), request);
    expect(second?.ownerId).toBe(first?.ownerId);
  });

  test("adopts on 127.0.0.1", async () => {
    const name = freshName();
    const request = new Request("http://127.0.0.1/");
    const first = await adoptDevelopmentUser(contextWith(name), request);
    expect(first?.ownerId).toBeTruthy();
    expect(await profileOf(first?.ownerId ?? "")).toMatchObject({
      displayName: name,
      timeZone: "UTC",
    });
    const second = await adoptDevelopmentUser(contextWith(name), request);
    expect(second?.ownerId).toBe(first?.ownerId);
  });

  test("adopts on a checkout's named https address", async () => {
    const name = freshName();
    const request = new Request(
      "https://steve-move-seed-fixtures.narrowleaf.localhost/inbox",
    );
    const first = await adoptDevelopmentUser(contextWith(name), request);
    expect(first?.ownerId).toBeTruthy();
    expect(await profileOf(first?.ownerId ?? "")).toMatchObject({
      displayName: name,
      timeZone: "UTC",
    });
  });

  test.each([
    "https://attacker.localhost/",
    "https://evil-narrowleaf.localhost/",
    "https://narrowleaf.localhost.evil.com/",
  ])("adopts nobody on the lookalike host %s", async (address) => {
    const owner = await adoptDevelopmentUser(
      contextWith(freshName()),
      new Request(address),
    );
    expect(owner).toBeNull();
  });

  test("adopts nobody on another host and creates nothing", async () => {
    const name = freshName();
    const owner = await adoptDevelopmentUser(
      contextWith(name),
      new Request("http://example.com/"),
    );
    expect(owner).toBeNull();
    expect(await directory().findUser("development", name)).toBeNull();
  });

  test("an empty, whitespace-only or absent variable adopts nobody", async () => {
    const request = new Request("http://localhost/");
    expect(await adoptDevelopmentUser(contextWith(""), request)).toBeNull();
    expect(await adoptDevelopmentUser(contextWith("   "), request)).toBeNull();
    expect(
      await adoptDevelopmentUser(contextWith(undefined), request),
    ).toBeNull();
  });

  test("a production build adopts nobody", async () => {
    const name = freshName();
    vi.stubEnv("DEV", false);
    expect(import.meta.env.DEV).toBe(false);
    const owner = await adoptDevelopmentUser(
      contextWith(name),
      new Request("http://localhost/"),
    );
    expect(owner).toBeNull();
    expect(await directory().findUser("development", name)).toBeNull();
  });

  test("the pause cookie stops adoption", async () => {
    const name = freshName();
    const context = contextWith(name);
    const paused = new Request("http://localhost/", {
      headers: { Cookie: "development-adoption-paused=1" },
    });
    expect(await adoptDevelopmentUser(context, paused)).toBeNull();
    const resumed = await adoptDevelopmentUser(
      context,
      new Request("http://localhost/"),
    );
    expect(resumed).not.toBeNull();
  });

  test("signing in as the same name is the same person as adoption", async () => {
    const name = freshName();
    const request = new Request("http://localhost/", {
      method: "POST",
      body: new URLSearchParams({ name }),
    });
    const identity = await developmentProvider.finish(
      request,
      contextWith(undefined),
    );
    if (identity instanceof Response) throw new Error("rejected");
    const signedIn = await completeSignIn(identity, contextWith(undefined), {
      request,
      returnPath: null,
    });
    if ("error" in signedIn) throw new Error(signedIn.error);
    const adopted = await adoptDevelopmentUser(
      contextWith(name),
      new Request("http://localhost/"),
    );
    expect(adopted?.ownerId).toBe(signedIn.ownerId);
  });
});
