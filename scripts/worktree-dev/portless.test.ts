import { describe, expect, it } from "vitest";
import {
  certificateAuthorityPath,
  listRoutes,
  parseRoutes,
  urlForName,
  workingDirectoryOf,
  type Runner,
} from "./portless.ts";

const route = {
  hostname: "topic.narrowleaf.localhost",
  url: "https://topic.narrowleaf.localhost",
  port: 5683,
  pid: 4242,
  registeredAt: 1,
};

const answering =
  (stdout: string, status: number | null = 0): Runner =>
  () => ({ status, stdout });

describe("parseRoutes", () => {
  it("reads the routes portless list --json prints", () => {
    expect(parseRoutes(JSON.stringify({ routes: [route] }))).toEqual([route]);
  });

  it("reads an empty list", () => {
    expect(parseRoutes('{"routes":[]}')).toEqual([]);
  });

  it.each([
    "",
    "not json",
    "[]",
    '{"routes":"no"}',
    '{"routes":[{"hostname":"x"}]}',
  ])("returns null for %j", (text) => {
    expect(parseRoutes(text)).toBeNull();
  });
});

describe("listRoutes", () => {
  it("returns the routes", () => {
    expect(listRoutes(answering(JSON.stringify({ routes: [route] })))).toEqual({
      ok: true,
      routes: [route],
    });
  });

  it("says so when Portless fails", () => {
    expect(listRoutes(answering("", 1))).toEqual({
      ok: false,
      reason: "Portless couldn't list its routes.",
    });
  });

  it("says so when the output isn't routes", () => {
    expect(listRoutes(answering("hello"))).toMatchObject({ ok: false });
  });
});

describe("urlForName", () => {
  it("reads the URL", () => {
    const run = answering(
      '{"name":"x","hostname":"h","url":"https://h:18443"}',
    );
    expect(urlForName("x.narrowleaf", run)).toBe("https://h:18443");
  });

  it("asks without worktree prefixes", () => {
    const seen: string[][] = [];
    urlForName("x.narrowleaf", (_command, commandArguments) => {
      seen.push(commandArguments);
      return { status: 0, stdout: "{}" };
    });
    expect(seen[0]).toEqual(["get", "x.narrowleaf", "--no-worktree", "--json"]);
  });

  it("returns null on failure or nonsense", () => {
    expect(urlForName("x", answering("", 1))).toBeNull();
    expect(urlForName("x", answering("nope"))).toBeNull();
  });
});

describe("certificateAuthorityPath", () => {
  it("reads the path", () => {
    expect(
      certificateAuthorityPath(
        answering('{"NODE_EXTRA_CA_CERTS":"/a/ca.pem"}'),
      ),
    ).toBe("/a/ca.pem");
  });

  it("returns null when there isn't one", () => {
    expect(certificateAuthorityPath(answering("{}"))).toBeNull();
    expect(certificateAuthorityPath(answering("", 1))).toBeNull();
  });
});

describe("workingDirectoryOf", () => {
  it("reads the n line of lsof -Fn output", () => {
    expect(workingDirectoryOf(7, answering("p7\nfcwd\nn/some/place\n"))).toBe(
      "/some/place",
    );
  });

  it("is null for a static alias, a failure or no line", () => {
    expect(workingDirectoryOf(0, answering("n/x\n"))).toBeNull();
    expect(workingDirectoryOf(7, answering("", 1))).toBeNull();
    expect(workingDirectoryOf(7, answering("p7\n"))).toBeNull();
  });
});
