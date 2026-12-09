import { expect, test } from "claude-code/testing";

import {
  bandText,
  relevantCondition,
  textColumns,
} from "../library/band-summary";
import type { LinearView, LocalObservation } from "../types";
import { emptyLinear } from "../library/state";
import { BAND, PANE, scriptHost, statusCommand, statusJson } from "./support";

function observation(
  state: LocalObservation["status"]["state"],
  extra = {},
): LocalObservation {
  return {
    isFromCli: true,
    receivedAt: 0,
    status: { checkoutPath: "/w", state, observedAt: "x", ...extra },
  };
}

const withIssue: LinearView = {
  ...emptyLinear,
  selection: { identifier: "NL-84", origin: "branch" },
  isVerified: true,
};

test("the band names the issue and one condition", () => {
  const text = bandText({ local: observation("ready"), linear: withIssue }, 80);
  expect(text).toBe("NL-84 · Local ready");
});

test("an unverified issue is marked, and no issue says so", () => {
  const unverified = { ...withIssue, isVerified: false };
  expect(
    bandText({ local: observation("stopped"), linear: unverified }, 80),
  ).toBe("NL-84? · Local stopped");
  expect(
    bandText({ local: observation("stopped"), linear: emptyLinear }, 80),
  ).toBe("No issue · Local stopped");
});

test("trouble outranks blockers, and blockers outrank a quiet server", () => {
  const blocked: LinearView = {
    ...withIssue,
    evidence: {
      identifier: "NL-84",
      title: "t",
      url: "u",
      status: "Backlog",
      gitBranchName: null,
      updatedAt: "x",
      blockers: [
        {
          identifier: "NL-83",
          title: "b",
          url: null,
          status: "Backlog",
          isOpen: true,
        },
      ],
      grooming: { state: "pending", text: "", groomedOn: null, isStale: false },
      criteria: [],
    },
  };
  expect(
    relevantCondition({ local: observation("failed"), linear: blocked }),
  ).toBe("Local failed");
  expect(
    relevantCondition({ local: observation("ready"), linear: blocked }),
  ).toBe("blocked by 1");
  expect(relevantCondition({ local: null, linear: emptyLinear })).toBe(
    "Local not read yet",
  );
});

test("a reading older than a minute says how old it is, and a fresh one stays plain", () => {
  const old = { ...observation("ready"), receivedAt: 1_000 };
  const at = (milliseconds: number) => 1_000 + milliseconds;
  const textAt = (milliseconds: number, local = old) =>
    bandText({ local, linear: emptyLinear, now: at(milliseconds) }, 80);
  expect(textAt(30_000)).toBe("No issue · Local ready");
  expect(textAt(60_000)).toBe("No issue · Local ready");
  expect(textAt(61_000)).toBe("No issue · Local ready (1 min old)");
  expect(textAt(5 * 60_000)).toBe("No issue · Local ready (5 min old)");
  expect(textAt(2 * 3_600_000)).toBe("No issue · Local ready (2 h old)");
  // Trouble is dated too: an old "unavailable" is exactly the reading that misleads.
  expect(
    textAt(5 * 60_000, {
      ...old,
      status: { ...old.status, state: "unavailable" },
    }),
  ).toBe("No issue · Local unavailable (5 min old)");
  // A model with no clock keeps the plain text.
  expect(bandText({ local: old, linear: emptyLinear }, 80)).toBe(
    "No issue · Local ready",
  );
});

test("a narrow band drops the address, then the issue, then truncates", () => {
  const model = {
    local: observation("ready", {
      httpsUrl: "https://nl-84.narrowleaf.localhost",
    }),
    linear: withIssue,
  };
  expect(bandText(model, 80)).toBe(
    "NL-84 · Local ready · https://nl-84.narrowleaf.localhost",
  );
  expect(bandText(model, 30)).toBe("NL-84 · Local ready");
  expect(bandText(model, 14)).toBe("Local ready");
  expect(bandText(model, 6)).toBe("Local…");
  expect(bandText(model, 0)).toBe("");
  // Details and its gap are set aside first, so 20 columns still read.
  expect(textColumns(40)).toBe(40 - "Details".length - 5);
  expect(textColumns(5)).toBe(0);
});

for (const surface of ["terminal", "desktop", "vscode", "mobile"] as const) {
  test(`the band draws a row with a Details button on ${surface}`, async ($, on) => {
    scriptHost(on, (argv) =>
      argv.join(" ") === statusCommand
        ? {
            stdout: statusJson({
              state: "ready",
              taskId: 1,
              httpsUrl: "https://x.narrowleaf.localhost",
            }),
          }
        : undefined,
    );
    const pane = await $.ui.mount({ ...PANE, surface });
    await pane.press({ key: "refresh" });
    await pane.unmount();
    const ui = await $.ui.mount({ ...BAND, surface });
    expect(await ui.find({ type: "Button", key: "details" })).toBeDefined();
    await ui.unmount();
  });
}

test("the band yields to a survey", async ($, on) => {
  scriptHost(on, () => undefined);
  on("ui.render", ($, event) => {
    const { Text } = $.ui.resolve(event);
    return <Text>engine</Text>;
  });
  const ui = await $.ui.mount({
    ...BAND,
    props: { ...BAND.props, hasSurvey: true },
    surface: "terminal",
  });
  expect(await ui.find({ type: "Button", key: "details" })).toBeUndefined();
  expect((await ui.find({ type: "Text", text: /engine/ }))?.text).toBe(
    "engine",
  );
  await ui.unmount();
});

test("Details opens the pane with focus, and Esc is how the prompt gets it back", async ($, on) => {
  scriptHost(on, () => undefined);
  const opened: unknown[] = [];
  on("ui.open", (_, event) => {
    opened.push(event);
    return { value: { isPlaced: true } };
  });
  const ui = await $.ui.mount({ ...BAND, surface: "terminal" });
  await ui.press({ key: "details" });

  expect(opened).toEqual([
    { id: "details", title: "Details", focus: true, closeOnEscape: true },
  ]);
  await ui.unmount();
});

test("a pane that cannot be placed is reported, not silently dropped", async ($, on) => {
  scriptHost(on, () => undefined);
  const toasts: (string | undefined)[] = [];
  on("ui.open", () => ({
    value: { isPlaced: false, reason: "no surface attached" },
  }));
  on("ui.toast", (_, event) => {
    toasts.push(event.text);
    return { value: undefined };
  });
  const ui = await $.ui.mount({ ...BAND, surface: "terminal" });
  await ui.press({ key: "details" });

  expect(toasts.join(" ")).toContain("no surface attached");
  await ui.unmount();
});

test("/narrowleaf opens the same pane", async ($, on) => {
  const { clock } = scriptHost(on, () => undefined);
  const opened: unknown[] = [];
  on("command.register", () => ({ value: { command: "narrowleaf" } }));
  on("session.start", (_, event) => ({ cwd: event.cwd }));
  on("ui.open", (_, event) => {
    opened.push(event);
    return { value: { isPlaced: true } };
  });
  await $.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
  const result = await $.command.run({
    command: "narrowleaf",
    args: "",
    origin: { kind: "user" },
    presentation: "inline",
  } as never);

  await clock.settle();
  expect(opened).toHaveLength(1);
  expect(JSON.stringify(result)).toContain("Details opened");
});
