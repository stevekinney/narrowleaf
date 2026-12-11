import { expect, test } from "claude-code/testing";

import { issueIds, linkIssues } from "../hooks/surfaces/issue-links";
import { seedState, selected } from "./surfaces-support";

const url = (id: string) => `https://linear.app/lost-gradient/issue/${id}`;
const base = { plugin: "narrowleaf-worktree", surface: "terminal" } as const;

test("ids become links, and code, links and branch names are left alone", () => {
  expect(linkIssues("See NL-84 and NL-86.")).toBe(
    `See [NL-84](${url("NL-84")}) and [NL-86](${url("NL-86")}).`,
  );
  expect(linkIssues("run `NL-84` now")).toBe("run `NL-84` now");
  expect(linkIssues("```\nNL-84\n```")).toBe("```\nNL-84\n```");
  expect(linkIssues("[NL-84](https://x.test/NL-84)")).toBe(
    "[NL-84](https://x.test/NL-84)",
  );
  expect(linkIssues("branch nl-84-local-tab or NL-84-foo")).toBe(
    "branch nl-84-local-tab or NL-84-foo",
  );
  expect(linkIssues(linkIssues("NL-1"))).toBe(`[NL-1](${url("NL-1")})`);
});

test("the ids of a prompt are distinct and in order", () => {
  expect(issueIds("NL-84 then NL-86, NL-84 again")).toEqual(["NL-84", "NL-86"]);
  expect(issueIds("nothing here")).toEqual([]);
});

// These mount the mod's own hooks module: registerIssueLinks must be wired in register.tsx.
test("a reply's text is rewritten and its other props are kept", async ($, on) => {
  const seen: unknown[] = [];
  on("ui.render", ($$, event) => {
    seen.push(event.props);
    const { Text } = $$.ui.resolve(event);
    return <Text>row</Text>;
  });
  const ui = await $.ui.mount({
    ...base,
    component: "AssistantMessage",
    props: { text: "Fix NL-84", isFirstOfReply: true },
  } as never);
  expect(seen).toEqual([
    { text: `Fix [NL-84](${url("NL-84")})`, isFirstOfReply: true },
  ]);
  await ui.unmount();
});

test("a prompt keeps its row and gets a row of links", async ($, on) => {
  on("ui.render", ($$, event) => {
    const { Text } = $$.ui.resolve(event);
    return <Text>prompt</Text>;
  });
  const ui = await $.ui.mount({
    ...base,
    component: "UserMessage",
    props: {
      text: "do NL-84 and NL-86",
      origin: { kind: "user" },
      isExpanded: true,
    },
  } as never);
  expect(await ui.find({ type: "Text", text: "prompt" })).toBeDefined();
  expect(await ui.find({ type: "Link", text: "NL-86" })).toBeDefined();
  await ui.unmount();
});

test("a subagent's row gets the selected issue once", async ($, on) => {
  seedState(on, { linear: selected });
  const labels: string[] = [];
  on("ui.render", (_, event) => {
    labels.push((event.props as { label: string }).label);
    return { type: "Text", props: {}, children: [] } as never;
  });
  const ui = await $.ui.mount({
    ...base,
    component: "AgentRow",
    props: { label: "reviewing", rowIds: [], isHidden: false },
  } as never);
  expect(labels).toEqual(["reviewing · NL-84"]);
  await ui.unmount();
});
