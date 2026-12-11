import { describe, expect, test } from "claude-code/testing";

import {
  addThreadPage,
  parseHttpResponse,
  parsePullList,
  parseRepository,
  parseThreadPage,
  rollupChecks,
  sameEtag,
} from "../library/pull-requests";
import { issue84, mcpAnswer } from "./linear-fixtures";
import { PANE, scriptHost, type Reply } from "./support";

const listUrl = "repos/example/narrowleaf/pulls?state=open&per_page=50";

function pull(number: number, sha: string, title = `Change ${String(number)}`) {
  return {
    number,
    title,
    html_url: `https://github.com/example/narrowleaf/pull/${String(number)}`,
    draft: false,
    head: { sha, ref: `branch-${String(number)}` },
  };
}

function listReply(items: unknown[], etag = 'W/"list-1"', extra = ""): Reply {
  // `gh api -i` prints the headers, a blank line and the body.
  return {
    stdout: `HTTP/2.0 200 OK\r\nEtag: ${etag}\r\n${extra}\r\n${JSON.stringify(items)}`,
  };
}

const notModified: Reply = {
  exitCode: 1,
  stdout:
    'HTTP/2.0 304 Not Modified\r\nCache-Control: private\r\nEtag: "list-1"\r\n\r\n',
  stderr: "gh: HTTP 304\n",
};

function checkRuns(
  runs: { name: string; status: string; conclusion: string | null }[],
): Reply {
  return {
    stdout: JSON.stringify({ total_count: runs.length, check_runs: runs }),
  };
}

function threadPage(resolved: boolean[], next: string | null): Reply {
  return {
    stdout: JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            reviewThreads: {
              pageInfo: { hasNextPage: next !== null, endCursor: next },
              nodes: resolved.map((isResolved) => ({ isResolved })),
            },
          },
        },
      },
    }),
  };
}

describe("reading what gh prints", () => {
  test("repositories from https and ssh remotes", () => {
    expect(
      parseRepository("https://github.com/stevekinney/narrowleaf.git"),
    ).toBe("stevekinney/narrowleaf");
    expect(parseRepository("git@github.com:stevekinney/narrowleaf.git")).toBe(
      "stevekinney/narrowleaf",
    );
    expect(parseRepository("https://example.com/x/y")).toBeNull();
    expect(parseRepository(null)).toBeNull();
  });

  test("a 304 exits 1 but its headers still parse, and its strong ETag equals the weak one", () => {
    // Captured from `gh api -i -H 'If-None-Match: …'` against GitHub on 2026-12-09.
    const response = parseHttpResponse(notModified.stdout ?? "");
    expect(response).toMatchObject({ status: 304, etag: '"list-1"' });
    expect(sameEtag('W/"list-1"', response?.etag ?? null)).toBe(true);
    expect(sameEtag(null, '"x"')).toBe(false);
  });

  test("a 200 splits headers from body and notices more pages", () => {
    const reply = listReply(
      [pull(1, "a")],
      'W/"e"',
      'Link: <https://api.github.com/x?page=2>; rel="next"\r\n',
    );
    const response = parseHttpResponse(reply.stdout ?? "");
    expect(response).toMatchObject({
      status: 200,
      etag: 'W/"e"',
      hasNextPage: true,
    });
    expect(parsePullList(response?.body ?? "")?.[0]).toMatchObject({
      number: 1,
      headSha: "a",
    });
  });

  test("garbage is refused, not guessed at", () => {
    expect(parseHttpResponse("not http")).toBeNull();
    expect(parsePullList("{}")).toBeNull();
    expect(parsePullList('[{"number":1}]')).toBeNull();
    expect(rollupChecks("nope", "a")).toBeNull();
    expect(parseThreadPage("{}")).toBeNull();
  });

  test("checks roll up at the commit they describe", () => {
    expect(
      rollupChecks(
        checkRuns([
          { name: "lint", status: "completed", conclusion: "success" },
        ]).stdout ?? "",
        "abc",
      ),
    ).toEqual({ headSha: "abc", state: "passing", failing: [] });
    expect(
      rollupChecks(
        checkRuns([
          { name: "lint", status: "completed", conclusion: "failure" },
        ]).stdout ?? "",
        "abc",
      ),
    ).toEqual({ headSha: "abc", state: "failing", failing: ["lint"] });
    expect(
      rollupChecks(
        checkRuns([{ name: "e2e", status: "in_progress", conclusion: null }])
          .stdout ?? "",
        "abc",
      )?.state,
    ).toBe("pending");
    expect(rollupChecks(checkRuns([]).stdout ?? "", "abc")?.state).toBe("none");
  });

  test("review threads add up across pages and finish only when no page remains", () => {
    const first = parseThreadPage(threadPage([false, true], "c1").stdout ?? "");
    const second = parseThreadPage(threadPage([false], null).stdout ?? "");
    if (first === null || second === null) throw new Error("unreadable");
    const afterFirst = addThreadPage(
      { unresolved: 0, isComplete: false },
      first,
    );
    expect(afterFirst).toEqual({ unresolved: 1, isComplete: false });
    expect(addThreadPage(afterFirst, second)).toEqual({
      unresolved: 2,
      isComplete: true,
    });
  });
});

type Script = Partial<{
  list: Reply;
  checks: (sha: string) => Reply;
  threads: (cursor: string | null) => Reply;
}>;

function githubHost(
  on: Parameters<typeof scriptHost>[0],
  script: () => Script,
  branch = "branch-named-hostnames",
) {
  const requests: string[] = [];
  const host = scriptHost(
    on,
    (argv) => {
      if (argv[0] !== "gh") return undefined;
      const line = argv.join(" ");
      requests.push(line);
      const current = script();
      if (line.includes(listUrl)) return current.list;
      const sha = /commits\/([^/]+)\/check-runs/.exec(line)?.[1];
      if (sha !== undefined) return current.checks?.(sha);
      if (argv.includes("graphql")) {
        const after = /after=(\S+)/.exec(line)?.[1] ?? null;
        return current.threads?.(after);
      }
      return { exitCode: 1, stderr: `unexpected gh call: ${line}` };
    },
    { branch },
  );
  on("mcp.call", (_, event) =>
    event.args["id"] === "NL-84"
      ? mcpAnswer(issue84)
      : mcpAnswer("Issue not found", true),
  );
  return { ...host, requests };
}

test("rows show the head’s checks, unresolved threads, the Linear issue and no unmatched preview", async ($, on) => {
  const { requests } = githubHost(on, () => ({
    list: listReply([
      pull(12, "sha-12", "NL-84: connect the Local pane"),
      pull(13, "sha-13"),
    ]),
    checks: (sha) =>
      sha === "sha-12"
        ? checkRuns([
            { name: "lint", status: "completed", conclusion: "failure" },
          ])
        : checkRuns([
            { name: "lint", status: "completed", conclusion: "success" },
          ]),
    threads: () => threadPage([false, false, true], null),
  }));
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:pull-requests" });

  expect(
    await ui.find({ type: "Link", text: /#12 NL-84: connect the Local pane/ }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: "example/narrowleaf" }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: "checks failing: lint" }),
  ).toBeDefined();
  expect(await ui.find({ type: "Text", text: "checks passing" })).toBeDefined();
  expect(
    (await ui.findAll({ type: "Text", text: /2 unresolved threads$/ })).length,
  ).toBe(2);
  expect(await ui.find({ type: "Text", text: /NL-84 Backlog$/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /NL-84\?/ })).toBeUndefined();
  // No Cloudflare evidence matches either head, so no preview fact is drawn at all.
  expect(
    await ui.find({ type: "Text", text: /preview smoke/ }),
  ).toBeUndefined();
  // Read-only: GETs and one GraphQL query; nothing that writes.
  for (const line of requests) {
    expect(line).not.toMatch(/-X|--method|POST|PUT|PATCH|DELETE|merge/i);
  }
  await ui.unmount();
});

test("an unfinished thread count shows Counting, never a number as final", async ($, on) => {
  githubHost(on, () => ({
    list: listReply([pull(12, "sha-12")]),
    checks: () => checkRuns([]),
    threads: (cursor) => threadPage([false], `after-${cursor ?? "start"}`),
  }));
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:pull-requests" });

  expect(
    await ui.find({ type: "Text", text: "counting threads…" }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /unresolved thread/ }),
  ).toBeUndefined();
  await ui.unmount();
});

test("threads on a second page are counted", async ($, on) => {
  githubHost(on, () => ({
    list: listReply([pull(12, "sha-12")]),
    checks: () => checkRuns([]),
    threads: (cursor) =>
      cursor === null
        ? threadPage([false, false], "page-2")
        : threadPage([false], null),
  }));
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:pull-requests" });
  expect(
    await ui.find({ type: "Text", text: /3 unresolved threads$/ }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: "counting threads…" }),
  ).toBeUndefined();
  await ui.unmount();
});

test("checks for an old head are shown as stale once the head moves", async ($, on) => {
  let head = "sha-old";
  let isReadable = true;
  githubHost(on, () => ({
    list: listReply([pull(12, head)], `W/"list-${head}"`),
    checks: (sha) =>
      isReadable
        ? checkRuns([
            { name: "lint", status: "completed", conclusion: "success" },
          ])
        : { exitCode: 1, stderr: `no checks for ${sha}` },
    threads: () => threadPage([], null),
  }));
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:pull-requests" });
  expect(await ui.find({ type: "Text", text: "checks passing" })).toBeDefined();

  head = "sha-new";
  isReadable = false;
  await ui.press({ key: "refresh" });

  expect(
    await ui.find({ type: "Text", text: "checks are for an older commit" }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: "checks passing" }),
  ).toBeUndefined();
  await ui.unmount();
});

test("a failed re-read keeps the snapshot, says so, and does not advance its time", async ($, on) => {
  let isReadable = true;
  const { clock } = githubHost(on, () => ({
    list: listReply([pull(12, "sha-12")]),
    checks: () =>
      isReadable
        ? checkRuns([
            { name: "lint", status: "completed", conclusion: "success" },
          ])
        : { exitCode: 1, stderr: "Checks could not be read." },
    threads: () => threadPage([], null),
  }));
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:pull-requests" });
  expect(await ui.find({ type: "Text", text: "checks passing" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "just now" })).toBeDefined();

  isReadable = false;
  await clock.advance(60_000);
  await ui.press({ key: "refresh" });

  expect(
    await ui.find({ type: "Text", text: "checks: last read failed" }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: "checks passing" }),
  ).toBeUndefined();
  expect(
    await ui.find({
      type: "Text",
      text: /1 of 1 rows could not be re-read/,
    }),
  ).toBeDefined();
  // The snapshot's own time did not move: a minute later it reads a minute old.
  expect(await ui.find({ type: "Text", text: "1 min ago" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "just now" })).toBeUndefined();
  await ui.unmount();
});

test("a 304 keeps the list but checks and threads are read again", async ($, on) => {
  let isUnchanged = false;
  let thread = [false];
  const { requests } = githubHost(on, () => ({
    list: isUnchanged ? notModified : listReply([pull(12, "sha-12")]),
    checks: () =>
      checkRuns([{ name: "lint", status: "completed", conclusion: "success" }]),
    threads: () => threadPage(thread, null),
  }));
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:pull-requests" });
  expect(
    await ui.find({ type: "Text", text: /1 unresolved thread$/ }),
  ).toBeDefined();

  isUnchanged = true;
  thread = [false, false, false];
  await ui.press({ key: "refresh" });

  const lists = requests.filter((line) => line.includes(listUrl));
  expect(lists[0]).not.toContain("If-None-Match");
  expect(lists[1]).toContain('If-None-Match: W/"list-1"');
  expect(await ui.find({ type: "Link", text: /#12/ })).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /3 unresolved threads$/ }),
  ).toBeDefined();
  expect(requests.filter((line) => line.includes("check-runs")).length).toBe(2);
  await ui.unmount();
});

test("throttling keeps the dated snapshot and says so", async ($, on) => {
  let isThrottled = false;
  const { clock } = githubHost(on, () => ({
    list: isThrottled
      ? {
          exitCode: 1,
          stdout:
            'HTTP/2.0 403 Forbidden\r\n\r\n{"message":"API rate limit exceeded"}',
          stderr: "gh: API rate limit exceeded (HTTP 403)",
        }
      : listReply([pull(12, "sha-12")]),
    checks: () => checkRuns([]),
    threads: () => threadPage([], null),
  }));
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:pull-requests" });
  isThrottled = true;
  await clock.advance(30_000);
  await ui.press({ key: "refresh" });

  expect(await ui.find({ type: "Link", text: /#12/ })).toBeDefined();
  expect(
    await ui.find({
      type: "Text",
      text: /GitHub is throttling this client; showing the last snapshot/,
    }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: "snapshot, 30 s ago" }),
  ).toBeDefined();
  await ui.unmount();
});

test("a checkout without a GitHub remote reads nothing", async ($, on) => {
  const calls: string[] = [];
  scriptHost(
    on,
    (argv) => {
      calls.push(argv.join(" "));
      return undefined;
    },
    { remote: "https://git.example.com/team/narrowleaf.git" },
  );
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:pull-requests" });

  expect(
    await ui.find({ type: "Text", text: /no GitHub remote/ }),
  ).toBeDefined();
  expect(calls.some((call) => call.startsWith("gh "))).toBe(false);
  await ui.unmount();
});
