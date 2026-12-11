import type { ThemeSetArgs } from "claude-code";
import { expect, test } from "claude-code/testing";

import { scriptHost, statusJson } from "./support";
import { checkColors } from "../hooks/look/make-colors.js";
import { unpaintedProblems } from "../hooks/look/theme";

test("the theme is one the desktop paints", () => {
  expect(unpaintedProblems).toEqual([]);
});

test("starting a session sets one look that serves both modes", async ($, on) => {
  const sets: ThemeSetArgs[] = [];
  const { clock } = scriptHost(on, () => ({
    stdout: statusJson({ state: "stopped" }),
  }));
  on("theme.set", (_, args) => {
    sets.push(args);
    return { value: { isDrawn: true, requestId: "theme" } };
  });
  on("command.register", () => ({ value: { command: "narrowleaf" } }));
  on("session.start", (_, event) => ({ cwd: event.cwd }));
  await $.session.start({ cwd: "/", surface: "desktop", isInteractive: true });
  await clock.settle();
  expect(sets).toHaveLength(1);
  expect(sets[0]?.overrideColorScheme).toBeUndefined();
  // Contrast lines under the design system's own bar still paint; only a refusal would not.
  expect(
    checkColors(sets[0]?.colors).filter((line) =>
      line.startsWith("Desktop won't paint"),
    ),
  ).toEqual([]);
});
