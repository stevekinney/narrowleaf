import { expect, test } from "claude-code/testing";

import { cardLines, placeholderText } from "../hooks/surfaces/welcome-card";
import { emptyLinear, emptyPullRequests } from "../library/state";
import { localIn, pullRequest, seedState, selected } from "./surfaces-support";

const WELCOME = {
  plugin: "narrowleaf-worktree",
  surface: "terminal",
  component: "Welcome",
  props: {
    version: "2.1.0",
    model: "m",
    plan: "p",
    cwd: "/w",
    agent: null,
    isLive: true,
  },
} as const;
const PLACEHOLDER = {
  plugin: "narrowleaf-worktree",
  surface: "terminal",
  component: "Placeholder",
  props: { text: null, sessionId: "s", file: null },
} as const;
const checkout = { root: "/w", branch: "nl-84-local-tab", remote: null };

test("the card names branch, Local, issue and pull requests", () => {
  const lines = cardLines({
    checkout,
    local: localIn("ready", "https://nl-84.narrowleaf.localhost"),
    linear: { ...selected, evidence: { status: "In Progress" } as never },
    pullRequests: {
      ...emptyPullRequests,
      observedAt: 1,
      rows: [pullRequest("passing", "NL-84")],
    },
  });
  expect(lines).toEqual([
    "Branch  nl-84-local-tab",
    "Local   ready · https://nl-84.narrowleaf.localhost",
    "Issue   NL-84 · In Progress",
    "PRs     1 open",
  ]);
});

test("what was never read is not shown as zero", () => {
  const lines = cardLines({
    checkout: null,
    local: null,
    linear: emptyLinear,
    pullRequests: emptyPullRequests,
  });
  expect(lines).toContain("PRs     not read yet");
  expect(lines).toContain("Issue   none selected");
});

test("the placeholder names the issue, and is null without one", () => {
  expect(placeholderText("NL-84")).toBe("Ask about NL-84…");
  expect(placeholderText(null)).toBeNull();
});

// These mount the mod's own hooks module: registerWelcomeCard must be wired in register.tsx.
test("the welcome keeps the engine's logo and adds the card", async ($, on) => {
  seedState(on, { checkout, local: localIn("stopped"), linear: selected });
  on("ui.render", ($$, event) => {
    const { Text } = $$.ui.resolve(event);
    return <Text>engine welcome</Text>;
  });
  const ui = await $.ui.mount(WELCOME as never);
  expect(await ui.find({ type: "Text", text: "engine welcome" })).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: "Branch  nl-84-local-tab" }),
  ).toBeDefined();
  await ui.unmount();
});

test("the placeholder reads Ask about NL-84…", async ($, on) => {
  seedState(on, { linear: selected });
  const texts: unknown[] = [];
  // The placeholder site reaches only hooks that name it.
  on("ui.render", { component: "Placeholder" }, (_, event, next) => {
    texts.push((event.props as { text: string | null }).text);
    return next(event);
  });
  const ui = await $.ui.mount(PLACEHOLDER as never);
  expect(texts).toEqual(["Ask about NL-84…"]);
  await ui.unmount();
});
