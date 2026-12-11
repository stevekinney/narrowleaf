import { expect, test } from "claude-code/testing";

import { explainQuestion } from "../hooks/look/context-menu";
import { issue84, mcpAnswer } from "./linear-fixtures";
import { scriptHost, statusCommand, statusJson } from "./support";

const MENU = {
  plugin: "narrowleaf-worktree",
  surface: "desktop",
  component: "ContextMenu",
} as const;
const https = "https://nl-84-local-tab.narrowleaf.localhost";

// Seeds the mod's own state through its own handlers, as a person would.
async function seed(
  $: Parameters<Parameters<typeof test>[1]>[0],
  on: Parameters<typeof scriptHost>[0],
  state: string,
) {
  scriptHost(on, (argv) =>
    argv.join(" ") === statusCommand
      ? {
          stdout: statusJson({
            state,
            ...(state === "ready" ? { taskId: 4, httpsUrl: https } : {}),
          }),
        }
      : undefined,
  );
  on("mcp.call", () => mcpAnswer(issue84));
  await $.command.run({ command: "narrowleaf", args: "status" });
  await $.command.run({ command: "narrowleaf", args: "issue NL-84" });
}

test("a ready server, a verified issue and a selection give three rows", async ($, on) => {
  const submitted: string[] = [];
  on("prompt.submit", (_, event) => {
    submitted.push(event.text);
    return { text: event.text };
  });
  await seed($, on, "ready");

  const ui = await $.ui.mount({
    ...MENU,
    props: { selection: { text: "why is this slow? token=abc123456789abcd" } },
  });
  expect(await ui.find({ type: "Link", text: "Open app" })).toBeDefined();
  expect(
    await ui.find({ type: "Link", text: "Open issue in Linear" }),
  ).toBeDefined();
  await ui.press({ key: "explain-this" });
  expect(submitted).toHaveLength(1);
  expect(submitted[0]).toContain("why is this slow?");
  expect(submitted[0]).not.toContain("abc123456789abcd");
  await ui.unmount();
});

test("a stopped server adds no app row", async ($, on) => {
  await seed($, on, "stopped");
  const ui = await $.ui.mount({
    ...MENU,
    props: { selection: { text: "hi" } },
  });
  expect(await ui.find({ type: "Link", text: "Open app" })).toBeUndefined();
  expect(await ui.find({ type: "Button" })).toBeDefined();
  await ui.unmount();
});

test("with nothing to add the menu is left alone", async ($, on) => {
  scriptHost(on, () => ({ stdout: statusJson({ state: "stopped" }) }));
  const ui = await $.ui.mount({ ...MENU, props: {} });
  expect(await ui.find({ type: "Link" })).toBeUndefined();
  expect(await ui.find({ type: "Button" })).toBeUndefined();
  await ui.unmount();
});

test("the question carries the clicked text", () => {
  expect(explainQuestion("x")).toContain("\n\nx");
});
