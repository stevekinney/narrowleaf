import { expect, test } from "claude-code/testing";

import { groomedIssue, issue83, issue84, mcpAnswer } from "./linear-fixtures";
import { PANE, scriptHost } from "./support";

type McpCall = {
  server: string;
  tool: string;
  parameters: Record<string, unknown>;
};

/** Answers get_issue from a table; anything else is a failure, so a stray write would show. */
function linearHost(
  on: Parameters<typeof scriptHost>[0],
  issues: Record<string, unknown>,
  where: Parameters<typeof scriptHost>[2] = {},
) {
  const host = scriptHost(on, () => undefined, where);
  const mcp: McpCall[] = [];
  on("mcp.call", (_, event) => {
    mcp.push({
      server: event.server,
      tool: event.tool,
      parameters: event.args,
    });
    const found = issues[String(event.args["id"])];
    if (event.tool !== "get_issue") return mcpAnswer("unexpected tool", true);
    return found === undefined
      ? mcpAnswer("Issue not found", true)
      : mcpAnswer(found);
  });
  return { ...host, mcp };
}

test("the branch’s issue appears once Linear confirms it, with its open blocker linked", async ($, on) => {
  const { mcp } = linearHost(on, { "NL-84": issue84, "NL-83": issue83 });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  expect(
    await ui.find({ type: "Text", text: /NL-84 Connect the Local pane/ }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /verified in Linear/ }),
  ).toBeDefined();
  const blocker = await ui.find({
    type: "Link",
    text: /NL-83 Draw the above-prompt band/,
  });
  expect(blocker?.text).toContain("In Progress");
  expect(
    await ui.find({ type: "Text", text: /Grooming pending/ }),
  ).toBeDefined();
  // Read-only: only get_issue, on the server named in the options.
  expect(new Set(mcp.map((call) => call.tool))).toEqual(new Set(["get_issue"]));
  expect(new Set(mcp.map((call) => call.server))).toEqual(
    new Set(["claude.ai Linear"]),
  );
  await ui.unmount();
});

test("missing criterion evidence stays unchecked", async ($, on) => {
  linearHost(on, { "NL-84": issue84, "NL-83": issue83 });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  const unverified = await ui.findAll({
    type: "Text",
    text: /^\[ \] unverified/,
  });
  const checked = await ui.findAll({
    type: "Text",
    text: /^\[x\] checked in Linear/,
  });
  expect(unverified).toHaveLength(2);
  expect(checked).toHaveLength(1);
  await ui.unmount();
});

test("explicit selection works when the branch names no issue", async ($, on) => {
  const { mcp } = linearHost(
    on,
    { "NL-90": groomedIssue },
    { branch: "branch-named-hostnames" },
  );
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });
  expect(
    await ui.find({ type: "Text", text: /No issue is selected/ }),
  ).toBeDefined();
  expect(mcp).toEqual([]);

  await ui.input({ key: "linear:issue", text: "90" });

  expect(mcp[0]?.parameters["id"]).toBe("NL-90");
  expect(await ui.find({ type: "Text", text: /NL-90/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /typed here/ })).toBeDefined();
  expect(
    await ui.find({
      type: "Text",
      text: /edited since: grooming may be stale/,
    }),
  ).toBeDefined();
  await ui.unmount();
});

test("a typed selection that is not an issue is rejected without asking Linear", async ($, on) => {
  const { mcp } = linearHost(on, {}, { branch: "branch-named-hostnames" });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });
  await ui.input({ key: "linear:issue", text: "drop table" });
  expect(mcp).toEqual([]);
  await ui.unmount();
});

test("an issue Linear does not have is said so and nothing is invented", async ($, on) => {
  linearHost(on, {}, { branch: "nl-999-ghost" });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  expect(
    await ui.find({ type: "Text", text: /Linear has no issue NL-999/ }),
  ).toBeDefined();
  expect(await ui.find({ type: "Text", text: /not verified/ })).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /Acceptance criteria/ }),
  ).toBeUndefined();
  await ui.unmount();
});

test("a blocker Linear cannot read counts as open, with its status unknown", async ($, on) => {
  linearHost(on, { "NL-84": issue84 });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  expect(
    await ui.find({ type: "Text", text: /NL-83 .*\(status unknown\)/ }),
  ).toBeDefined();
  await ui.unmount();
});

test("a failed refresh keeps the last evidence and says why", async ($, on) => {
  let isDown = false;
  scriptHost(on, () => undefined);
  on("mcp.call", (_, event) => {
    if (isDown) throw new Error("server is not connected");
    return mcpAnswer(event.args["id"] === "NL-83" ? issue83 : issue84);
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });
  isDown = true;
  await ui.press({ key: "refresh" });

  expect(
    await ui.find({
      type: "Text",
      text: /Could not reach the "claude.ai Linear" server/,
    }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /NL-84 Connect the Local pane/ }),
  ).toBeDefined();
  await ui.unmount();
});

test("old evidence is visibly dated when the tab is drawn again", async ($, on) => {
  const { clock } = linearHost(on, { "NL-84": issue84, "NL-83": issue83 });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });
  await ui.unmount();
  await clock.advance(30 * 60_000);

  const again = await $.ui.mount({ ...PANE, surface: "terminal" });
  expect(
    await again.find({ type: "Text", text: /30 min ago\), stale/ }),
  ).toBeDefined();
  await again.unmount();
});

test(
  "a configured server name is the one called",
  { options: { linearServer: "Linear (team)" } },
  async ($, on) => {
    const { mcp } = linearHost(on, { "NL-84": issue84, "NL-83": issue83 });
    const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
    await ui.press({ key: "tab:linear" });
    expect(new Set(mcp.map((call) => call.server))).toEqual(
      new Set(["Linear (team)"]),
    );
    await ui.unmount();
  },
);

test("a branch switched during the session is noticed and the old issue's evidence is dropped", async ($, on) => {
  let branch = "nl-84-local-tab";
  const host = scriptHost(on, (argv) =>
    argv.join(" ") === "git branch --show-current"
      ? { stdout: `${branch}\n` }
      : undefined,
  );
  on("mcp.call", (_, event) =>
    mcpAnswer(event.args["id"] === "NL-83" ? issue83 : issue84),
  );
  void host;
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });
  expect(
    await ui.find({ type: "Text", text: /NL-84 Connect the Local pane/ }),
  ).toBeDefined();

  branch = "nl-83-band";
  await ui.press({ key: "refresh" });

  expect(
    await ui.find({ type: "Text", text: /NL-83 Draw the above-prompt band/ }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /NL-84 Connect the Local pane/ }),
  ).toBeUndefined();
  await ui.unmount();
});

test("blockers past the lookup limit stay open and unknown instead of disappearing", async ($, on) => {
  const identifiers = Array.from({ length: 10 }, (_, at) => `NL-${100 + at}`);
  const done = (id: string) => ({
    ...issue83,
    id,
    title: `Blocker ${id}`,
    status: "Done",
    statusType: "completed",
  });
  const issues: Record<string, unknown> = {
    "NL-84": {
      ...issue84,
      relations: {
        blocks: [],
        blockedBy: identifiers.map((id) => ({ id, title: `Blocker ${id}` })),
      },
    },
    ...Object.fromEntries(identifiers.map((id) => [id, done(id)])),
  };
  const { mcp } = linearHost(on, issues);
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  // The first eight are looked up and done; the ninth and tenth were never checked.
  expect(mcp).toHaveLength(9);
  expect(
    await ui.find({
      type: "Text",
      text: /NL-108 Blocker NL-108 \(status unknown\)/,
    }),
  ).toBeDefined();
  expect(
    await ui.find({
      type: "Text",
      text: /NL-109 Blocker NL-109 \(status unknown\)/,
    }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Link", text: /NL-100 Blocker NL-100/ }),
  ).toBeUndefined();
  await ui.unmount();
});
