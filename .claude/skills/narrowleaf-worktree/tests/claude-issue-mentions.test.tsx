import { expect, test } from "claude-code/testing";

import { suggestionRows } from "../hooks/claude/issue-mentions";
import { issue84, mcpAnswer } from "./linear-fixtures";
import { scriptHost } from "./support";

const known = [
  { identifier: "NL-84", description: "selected issue" },
  { identifier: "NL-90", description: "this branch's issue" },
];

test("typing @NL- offers the known issues first, in order", () => {
  expect(suggestionRows("", known).map((row) => row.label)).toEqual([
    "@NL-84",
    "@NL-90",
  ]);
});

test("a typed number narrows the known issues and is offered as typed", () => {
  expect(suggestionRows("8", known).map((row) => row.label)).toEqual([
    "@NL-84",
    "@NL-8",
  ]);
  const rows = suggestionRows("123", known);
  expect(rows.map((row) => row.text)).toEqual(["@NL-123 "]);
  expect(rows[0]?.description).toMatch(/Linear/);
});

test("a number that is already listed is not offered twice", () => {
  expect(suggestionRows("84", known).map((row) => row.label)).toEqual([
    "@NL-84",
  ]);
});

function submitHost(
  on: Parameters<typeof scriptHost>[0],
  answer: () => unknown,
) {
  scriptHost(on, () => undefined);
  const asked: string[] = [];
  on("mcp.call", (_, event) => {
    asked.push(`${event.tool}:${String(event.args["id"])}`);
    return answer() as ReturnType<typeof mcpAnswer>;
  });
  on("prompt.submit", (_, event) => ({
    text: event.text,
    context: event.context,
  }));
  return asked;
}

test("sending @NL-84 attaches the issue as quoted context and leaves the text alone", async ($, on) => {
  const asked = submitHost(on, () => mcpAnswer(issue84));

  const result = await $.prompt.submit({ text: "Is @NL-84 done?" });

  expect(result.text).toBe("Is @NL-84 done?");
  const context = (result.context ?? []).join("\n");
  expect(context).toContain('<linear-issue id="NL-84">');
  expect(context).toContain("Linear status: Backlog");
  expect(context).toContain("- [x] Open app points to the verified URL.");
  expect(new Set(asked.map((call) => call.split(":")[0]))).toEqual(
    new Set(["get_issue"]),
  );
});

test("a lookup that fails attaches nothing and the prompt still goes", async ($, on) => {
  submitHost(on, () => {
    throw new Error("server is not connected");
  });

  const result = await $.prompt.submit({ text: "Look at @NL-84" });

  expect(result.text).toBe("Look at @NL-84");
  expect(result.context ?? []).toEqual([]);
});

test("an issue Linear does not have attaches nothing", async ($, on) => {
  submitHost(on, () => mcpAnswer("Issue not found", true));

  const result = await $.prompt.submit({ text: "See @NL-9999" });

  expect(result.context ?? []).toEqual([]);
});

test("a message without a mention asks Linear nothing", async ($, on) => {
  const asked = submitHost(on, () => mcpAnswer(issue84));

  await $.prompt.submit({
    text: "an email@NL-84.example and NL-84 without an at sign",
  });

  expect(asked).toEqual([]);
});
