import { expect, test } from "claude-code/testing";

import { statusText } from "../hooks/conversation/status-line";
import { emptyLinear } from "../library/state";
import type { LinearView, LocalObservation, LocalState } from "../types";

function observation(state: LocalState): LocalObservation {
  return {
    isFromCli: true,
    receivedAt: 0,
    status: { checkoutPath: "/w", state, observedAt: "x" },
  };
}

const issue: LinearView = {
  ...emptyLinear,
  selection: { identifier: "NL-84", origin: "branch" },
  isVerified: true,
  evidence: {
    identifier: "NL-84",
    title: "Local tab",
    url: "u",
    status: "Done",
    gitBranchName: null,
    updatedAt: "x",
    blockers: [],
    grooming: { state: "groomed", text: "", groomedOn: null, isStale: false },
    criteria: [],
  },
};

const checkout = { root: "/w", branch: "nl-84-local-tab", remote: null };

test("the line names the server's state, then the issue and its Linear status", () => {
  const model = { local: observation("ready"), linear: issue, checkout };
  expect(statusText(model)).toBe("● Ready · NL-84 Done");
  expect(
    statusText({
      ...model,
      linear: { ...issue, isVerified: false, evidence: null },
    }),
  ).toBe("● Ready · NL-84?");
  expect(statusText({ ...model, linear: emptyLinear })).toBe(
    "● Ready · nl-84-local-tab",
  );
  expect(statusText({ ...model, local: observation("failed") })).toBe(
    "✕ Failed · NL-84 Done",
  );
  expect(statusText({ local: null, linear: emptyLinear, checkout })).toBe(
    "○ Local not read · nl-84-local-tab",
  );
  expect(
    statusText({ local: null, linear: emptyLinear, checkout: null }),
  ).toBeUndefined();
});
