import { expect, test } from "claude-code/testing";

import { alertFor } from "../hooks/conversation/ready-alert";
import type { LocalObservation, LocalState } from "../types";

function observation(state: LocalState, extra = {}): LocalObservation {
  return {
    isFromCli: true,
    receivedAt: 0,
    status: { checkoutPath: "/w", state, observedAt: "x", ...extra },
  };
}

const url = "https://nl-84.narrowleaf.localhost";

test("coming up chimes, going down toasts, and anything else is quiet", () => {
  expect(
    alertFor(observation("starting"), observation("ready", { httpsUrl: url })),
  ).toEqual({
    text: `Dev server ready · ${url}`,
    isChime: true,
  });
  expect(alertFor(observation("stopped"), observation("ready"))?.text).toBe(
    "Dev server ready",
  );
  expect(
    alertFor(
      observation("ready"),
      observation("failed", { reason: "port 3000 is taken" }),
    ),
  ).toEqual({ text: "Dev server failed · port 3000 is taken", isChime: false });
  expect(alertFor(observation("ready"), observation("unavailable"))?.text).toBe(
    "Dev server unavailable",
  );
  expect(alertFor(observation("ready"), observation("ready"))).toBeNull();
  expect(alertFor(observation("ready"), observation("stopped"))).toBeNull();
  expect(alertFor(observation("starting"), observation("failed"))).toBeNull();
  // No earlier reading is a baseline, not a change.
  expect(alertFor(null, observation("ready"))).toBeNull();
  expect(alertFor(undefined, observation("ready"))).toBeNull();
});
