import type { EngineInterface, PluginOptions, Register } from "claude-code";

import { refreshCheckout, seedSelection } from "../library/checkout";
import { isStale, refreshLocal, refreshTab } from "../library/refresh";
import { createSources } from "../library/sources";
import { readTab } from "../library/state";
import { band } from "../views/band";
import { detailsPane } from "../views/details-pane";
import {
  registerClaudeFeatures,
  startClaudeFeatures,
} from "./claude/register-all";
import { registerIssueThroughCompaction } from "./behaviour/issue-through-compaction";
import { registerNextPrompt } from "./behaviour/next-prompt";
import { registerSafeCommands } from "./behaviour/safe-commands";
import { registerWorktrunkWorktrees } from "./behaviour/worktrunk-worktrees";
import { registerReadyAlert } from "./conversation/ready-alert";
import { pinStatusLine, registerStatusLine } from "./conversation/status-line";
import { registerToolCards } from "./conversation/tool-cards";
import { registerContextMenu } from "./look/context-menu";
import { registerCloudflareChoice } from "./session/cloudflare-choice";
import { startCheckPolling } from "./session/poll-checks";
import { registerStopServer } from "./session/stop-server";
import { registerTestLedger } from "./session/test-ledger";
import { registerAmbientTint } from "./surfaces/ambient-tint";
import { registerIssueLinks } from "./surfaces/issue-links";
import { registerTestProgress } from "./surfaces/test-progress";
import { registerWelcomeCard } from "./surfaces/welcome-card";
import {
  handleNarrowleafArguments,
  registerNarrowleafAutocomplete,
} from "./look/subcommands";
import { applyTheme } from "./look/theme";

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
  return "Details opened.";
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
  registerClaudeFeatures(on, options);
  registerToolCards(on, options);
  registerStatusLine(on, options);
  registerReadyAlert(on, options);
  registerWorktrunkWorktrees(on, options);
  registerSafeCommands(on, options);
  registerNextPrompt(on, options);
  registerIssueThroughCompaction(on, options);
  registerCloudflareChoice(on, options);
  registerStopServer(on, options);
  registerTestLedger(on, options);
  registerTestProgress(on, options);
  registerAmbientTint(on, options);
  registerWelcomeCard(on, options);
  registerIssueLinks(on, options);

  on("session.start", async ($, event, next) => {
    await $.command.register({
      name: COMMAND,
      description:
        "Narrowleaf worktree: open Details, or start, stop, status, logs, issue NL-84",
    });
    // The tools and agent type are extras: failing to register them must not cost the band.
    try {
      await startClaudeFeatures($);
    } catch (error) {
      $.ui.log(`Narrowleaf tools were not registered: ${String(error)}`);
    }
    const started = await next(event);
    void applyTheme($);
    startCheckPolling($, options);
    void bootstrap($).then(() => pinStatusLine($));
    return started;
  });

  // Nothing else refreshes the band between turns, so a server started or stopped outside the pane
  // would show its old state until Details opened. A turn ending is a cheap, natural moment to
  // read again: one CLI call, never from a render.
  on("session.state", async ($, event, next) => {
    if (event.status === "idle") void refreshLocal($);
    return next(event);
  });

  on("command.run", { command: COMMAND }, async ($, event) => {
    const answer = await handleNarrowleafArguments($, event.args, options);
    return answer ?? { text: await openDetails($, options) };
  });

  registerContextMenu(on, options);
  registerNarrowleafAutocomplete(on, options);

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
