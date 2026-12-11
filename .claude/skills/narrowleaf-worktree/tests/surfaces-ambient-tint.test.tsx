import { expect, test } from "claude-code/testing";

import { tintFor } from "../hooks/surfaces/ambient-tint";
import { emptyLinear, emptyPullRequests } from "../library/state";
import {
  localIn,
  pullRequest,
  seedState,
  selected,
  type Seed,
} from "./surfaces-support";

const UNDERLAY = {
  plugin: "narrowleaf-worktree",
  surface: "terminal",
  component: "Underlay",
  props: { columns: 80, rows: 24, isWorking: false, view: {} },
} as const;

function facts(seed: Seed) {
  return {
    checkout: null,
    local: seed.local ?? null,
    linear: seed.linear ?? emptyLinear,
    pullRequests: seed.pullRequests ?? emptyPullRequests,
  };
}

test("the tint follows Local and the selected issue's checks", () => {
  expect(tintFor(facts({ local: localIn("ready") }))).toBe("green");
  expect(tintFor(facts({ local: localIn("failed") }))).toBe("red");
  expect(tintFor(facts({ local: localIn("unavailable") }))).toBe("red");
  expect(tintFor(facts({ local: localIn("stopped") }))).toBeNull();
  expect(tintFor(facts({}))).toBeNull();
  const failing = {
    ...emptyPullRequests,
    rows: [pullRequest("failing", "NL-84")],
  };
  expect(
    tintFor(
      facts({
        local: localIn("ready"),
        linear: selected,
        pullRequests: failing,
      }),
    ),
  ).toBe("red");
  // Another issue's failing checks do not count.
  expect(
    tintFor(
      facts({
        local: localIn("stopped"),
        linear: selected,
        pullRequests: {
          ...emptyPullRequests,
          rows: [pullRequest("failing", "NL-90")],
        },
      }),
    ),
  ).toBeNull();
});

// These tests run the mod's own hooks module, so registerAmbientTint must be wired in register.tsx.
test("a ready server draws one faint green row", async ($, on) => {
  seedState(on, { local: localIn("ready") });
  const ui = await $.ui.mount(UNDERLAY as never);
  expect(await ui.find({ key: "tint-green" })).toBeDefined();
  await ui.unmount();
});

test("with nothing to say it passes on", async ($, on) => {
  seedState(on, { local: localIn("stopped") });
  on("ui.render", ($$, event) => {
    const { Text } = $$.ui.resolve(event);
    return <Text>engine</Text>;
  });
  const ui = await $.ui.mount(UNDERLAY as never);
  expect(await ui.find({ key: "tint-green" })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: "engine" })).toBeDefined();
  await ui.unmount();
});
