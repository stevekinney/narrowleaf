import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readDevelopmentUserName, seedDevelopmentUser } from "./seed.ts";

type RecordedCall = { url: string; init: RequestInit | undefined };

function stubFetch(respond: () => Response) {
  const calls: RecordedCall[] = [];
  const fetchImplementation: typeof fetch = (input, init) => {
    calls.push({ url: new Request(input).url, init });
    return Promise.resolve(respond());
  };
  return { calls, fetchImplementation };
}

const readFailureMessage =
  "The dev server answered 200, but the reply couldn't be read.";

describe("seedDevelopmentUser", () => {
  it("posts to the seed route and reports how many tasks it added", async () => {
    const { calls, fetchImplementation } = stubFetch(() =>
      Response.json({ ownerId: "x", seeded: 25 }),
    );
    const result = await seedDevelopmentUser({
      port: 5683,
      developmentUserName: "dev-alex",
      fetchImplementation,
    });
    expect(result).toEqual({
      exitCode: 0,
      message: "Added 25 tasks to dev-alex's Inbox.",
    });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.url).toBe("http://localhost:5683/development/seed");
    expect(call?.init?.method).toBe("POST");
    expect(new Headers(call?.init?.headers).get("Origin")).toBe(
      "http://localhost:5683",
    );
    expect(new Headers(call?.init?.headers).has("Cookie")).toBe(false);
    expect(call?.init?.redirect).toBe("manual");
  });

  it("asks for the dev server when the request throws", async () => {
    const { fetchImplementation } = stubFetch(() => {
      throw new TypeError("fetch failed");
    });
    const result = await seedDevelopmentUser({
      port: 5683,
      developmentUserName: "dev-alex",
      fetchImplementation,
    });
    expect(result).toEqual({
      exitCode: 1,
      message: "Start the dev server with pnpm run dev first.",
    });
  });

  it("says the reply couldn't be read when reading the body is aborted", async () => {
    const body = new ReadableStream({
      pull(controller) {
        controller.error(
          new DOMException("The operation was aborted.", "AbortError"),
        );
      },
    });
    const { fetchImplementation } = stubFetch(
      () => new Response(body, { status: 200 }),
    );
    const result = await seedDevelopmentUser({
      port: 5683,
      developmentUserName: "dev-alex",
      fetchImplementation,
    });
    expect(result).toEqual({ exitCode: 1, message: readFailureMessage });
  });

  it("says the reply couldn't be read when the body isn't JSON", async () => {
    const { fetchImplementation } = stubFetch(
      () => new Response("not json", { status: 200 }),
    );
    const result = await seedDevelopmentUser({
      port: 5683,
      developmentUserName: "dev-alex",
      fetchImplementation,
    });
    expect(result).toEqual({ exitCode: 1, message: readFailureMessage });
  });

  it.each([
    [
      "a 302",
      () =>
        new Response(null, { status: 302, headers: { Location: "/sign-in" } }),
      "302",
    ],
    ["a 404", () => new Response("Not found", { status: 404 }), "404"],
    ["a 500", () => new Response("Broken", { status: 500 }), "500"],
    ["a 200 without a count", () => Response.json({}), "200"],
    ["a 200 with a text count", () => Response.json({ seeded: "25" }), "200"],
  ])(
    "explains how to check the setup after %s",
    async (_name, respond, status) => {
      const { fetchImplementation } = stubFetch(respond);
      const result = await seedDevelopmentUser({
        port: 5683,
        developmentUserName: "dev-alex",
        fetchImplementation,
      });
      expect(result.exitCode).toBe(1);
      expect(result.message).toBe(
        `The dev server answered ${status}. Check NARROWLEAF_DEV_USER in applications/web/.dev.vars, then restart pnpm run dev.`,
      );
    },
  );

  it("makes no request without a development user name", async () => {
    const { calls, fetchImplementation } = stubFetch(() =>
      Response.json({ seeded: 25 }),
    );
    const result = await seedDevelopmentUser({
      port: 5683,
      developmentUserName: null,
      fetchImplementation,
    });
    expect(result).toEqual({
      exitCode: 1,
      message: "Set NARROWLEAF_DEV_USER in applications/web/.dev.vars first.",
    });
    expect(calls).toHaveLength(0);
  });

  it("sends Origin as set and sees a redirect as a 302 with Node's own fetch", async () => {
    const origins: (string | undefined)[] = [];
    const server = createServer((request, response) => {
      origins.push(request.headers.origin);
      response.writeHead(302, { Location: "/sign-in" }).end();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const address = server.address();
      if (address === null || typeof address === "string")
        throw new Error("No port.");
      const { port } = address;
      const result = await seedDevelopmentUser({
        port,
        developmentUserName: "dev-alex",
      });
      expect(origins).toEqual([`http://localhost:${String(port)}`]);
      expect(result.message.startsWith("The dev server answered 302.")).toBe(
        true,
      );
    } finally {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
  });
});

describe("readDevelopmentUserName", () => {
  const directories: string[] = [];

  function fileWith(contents: string): string {
    const directory = mkdtempSync(join(tmpdir(), "narrowleaf-seed-"));
    directories.push(directory);
    const path = join(directory, ".dev.vars");
    writeFileSync(path, contents);
    return path;
  }

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("reads the name next to other variables", () => {
    const path = fileWith(
      "NARROWLEAF_DEV_USER=dev-alex\nNARROWLEAF_INVITE_CODE=x\n",
    );
    expect(readDevelopmentUserName(path)).toBe("dev-alex");
  });

  it("returns null for a missing file", () => {
    expect(
      readDevelopmentUserName(
        join(tmpdir(), "narrowleaf-no-such-file", ".dev.vars"),
      ),
    ).toBe(null);
  });

  it("returns null when the variable is missing or empty", () => {
    expect(
      readDevelopmentUserName(fileWith("NARROWLEAF_INVITE_CODE=x\n")),
    ).toBe(null);
    expect(readDevelopmentUserName(fileWith("NARROWLEAF_DEV_USER=\n"))).toBe(
      null,
    );
  });
});
