import { expect, test } from "claude-code/testing";

import { issue83, issue84, mcpAnswer } from "./linear-fixtures";
import { PANE, scriptHost } from "./support";

type Tool = { name: string; description: string; mcp: boolean };

function tools(...names: string[]): Tool[] {
  return names.map((name) => ({ name, description: "", mcp: true }));
}

const linearTools = (server: string) =>
  tools(
    `mcp__${server}__get_issue`,
    `mcp__${server}__list_issues`,
    `mcp__${server}__list_issue_statuses`,
  );

// The Desktop app connects the Linear connector under a UUID, so the default name
// "claude.ai Linear" matched no connected server and the tab showed an error.
function host(
  on: Parameters<typeof scriptHost>[0],
  connected: Tool[],
  worksOn: string | null,
) {
  scriptHost(on, () => undefined);
  const servers: string[] = [];
  const lookups = { count: 0 };
  on("tool.list", () => {
    lookups.count += 1;
    return { value: connected };
  });
  on("mcp.call", (_, event) => {
    servers.push(event.server);
    if (event.server !== worksOn) {
      throw new Error(
        `no connected MCP tool "${event.tool}" on a server named "${event.server}"`,
      );
    }
    return mcpAnswer(event.args["id"] === "NL-83" ? issue83 : issue84);
  });
  return { servers, lookups };
}

test("a Linear connector under another name is found and used, blockers included", async ($, on) => {
  const uuid = "dd1fe27e-e517-408a-a1da-4f9ca6874fc8";
  const { servers } = host(
    on,
    [...linearTools(uuid), ...tools("mcp__other__read_page")],
    uuid,
  );
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  expect(await ui.find({ type: "Text", text: "NL-84" })).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /^Connect the Local pane/ }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /Could not reach/ }),
  ).toBeUndefined();
  // The configured name was tried once, then every later call used the one that was found.
  expect(
    servers.filter((server) => server === "claude.ai Linear"),
  ).toHaveLength(1);
  expect(servers.filter((server) => server === uuid).length).toBeGreaterThan(1);
  await ui.unmount();
});

test("the configured server is used as it is and nothing is looked up", async ($, on) => {
  const { servers, lookups } = host(
    on,
    linearTools("dd1fe27e"),
    "claude.ai Linear",
  );
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  expect(new Set(servers)).toEqual(new Set(["claude.ai Linear"]));
  expect(lookups.count).toBe(0);
  await ui.unmount();
});

test("with no Linear server connected the tab says what is connected", async ($, on) => {
  host(on, tools("mcp__tracker__get_issue", "mcp__other__read_page"), null);
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  const message = await ui.find({ type: "Text", text: /Could not reach/ });
  expect(message?.text).toContain('"claude.ai Linear"');
  expect(message?.text).toContain("Connected servers with get_issue: tracker");
  await ui.unmount();
});

test("with nothing that has get_issue the tab says to connect Linear", async ($, on) => {
  host(on, tools("mcp__other__read_page"), null);
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  expect(
    await ui.find({
      type: "Text",
      text: /No connected server has a get_issue tool/,
    }),
  ).toBeDefined();
  await ui.unmount();
});

test("two servers that look like Linear are named, not guessed between", async ($, on) => {
  host(on, [...linearTools("first"), ...linearTools("second")], null);
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  const message = await ui.find({ type: "Text", text: /Could not reach/ });
  expect(message?.text).toContain(
    "Several connected servers look like Linear (first, second)",
  );
  expect(message?.text).toContain("set linearServer");
  await ui.unmount();
});

test("a failing tool list leaves the plain error and does not break the tab", async ($, on) => {
  scriptHost(on, () => undefined);
  on("tool.list", () => {
    throw new Error("no listing");
  });
  on("mcp.call", (_, event) => {
    throw new Error(`no connected MCP tool "${event.tool}"`);
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:linear" });

  expect(
    await ui.find({
      type: "Text",
      text: /Could not reach the "claude.ai Linear" server/,
    }),
  ).toBeDefined();
  await ui.unmount();
});
