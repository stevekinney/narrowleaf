import type { EngineInterface, PluginOptions, Register } from "claude-code";

import { refreshCheckout, seedSelection } from "../library/checkout";
import { isStale, refreshLocal, refreshTab } from "../library/refresh";
import { createSources } from "../library/sources";
import { readTab } from "../library/state";
import { band } from "../views/band";
import { detailsPane } from "../views/details-pane";

const PANE = "details";
const COMMAND = "narrowleaf";

type Engine = EngineInterface;

// Opens with the keyboard (Esc closes it and the prompt has the keys again) and starts a read only
// when what the active tab shows is stale.
async function openDetails($: Engine, options: PluginOptions): Promise<string> {
  const opened = await $.ui.open({
    id: PANE,
    title: "Details",
    focus: true,
    closeOnEscape: true,
  });
  if (!opened.isPlaced) return `Details could not open: ${opened.reason}`;
  // The band shows what Local last read, which may be old; reading it is one quick CLI call.
  void refreshLocal($);
  const active = await readTab($);
  if (await isStale($, active)) {
    void refreshTab($, active, { sources: createSources($, options), options });
  }
  return "Details opened. Esc returns to the prompt.";
}

// Cheap and local: who the checkout is and the dev server's state. No provider is asked yet.
async function bootstrap($: Engine): Promise<void> {
  await refreshCheckout($);
  await seedSelection($);
  await refreshLocal($);
}

async function pressDetails($: Engine, options: PluginOptions): Promise<void> {
  const message = await openDetails($, options);
  if (!message.startsWith("Details opened")) $.ui.toast(message);
}

export const register: Register = (on, options) => {
  on("session.start", async ($, event, next) => {
    await $.command.register({
      name: COMMAND,
      description: "Open the Narrowleaf worktree Details pane",
    });
    const started = await next(event);
    void bootstrap($);
    return started;
  });

  // Nothing else refreshes the band between turns, so a server started or stopped outside the pane
  // would show its old state until Details opened. A turn ending is a cheap, natural moment to
  // read again: one CLI call, never from a render.
  on("session.state", async ($, event, next) => {
    if (event.status === "idle") void refreshLocal($);
    return next(event);
  });

  on("command.run", { command: COMMAND }, async ($) => ({
    text: await openDetails($, options),
  }));

  on("ui.render", { component: "AbovePrompt" }, async ($, event, next) => {
    if (event.props.hasSurvey) return next(event);
    return band($, $.ui.resolve(event), {
      bodyColumns: event.props.bodyColumns,
      openDetails: () => pressDetails($, options),
    });
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, event) =>
    detailsPane($, $.ui.resolve(event), {
      sources: createSources($, options),
      options,
    }),
  );
};
