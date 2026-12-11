import type { EngineInterface } from "claude-code";

import type { ExplanationSubject, TabName } from "../types";
import { cloudflareObservationKey } from "../library/cloudflare-evidence";
import {
  cloudflareOffer,
  explanationNote,
  linearOffer,
  localOffer,
} from "../library/explanations";
import { linearObservationKey } from "../library/linear-evidence";
import { localObservationKey } from "../library/local-status";
import {
  explain,
  refreshTab,
  runLocal,
  selectIssue,
  showTab,
} from "../library/refresh";
import type { Context } from "../library/sources";
import {
  readCloudflare,
  readExplanations,
  readLinear,
  readLocal,
  readLocalBusy,
  readLocalResult,
  readPullRequests,
  readTab,
} from "../library/state";
import { cloudflareTab } from "./cloudflare-tab";
import type { Ui } from "./elements";
import { linearTab } from "./linear-tab";
import { localTab } from "./local-tab";
import { pullRequestsTab } from "./pull-requests-tab";

type Engine = EngineInterface;

const tabs: readonly { name: TabName; label: string; hotkey: string }[] = [
  { name: "local", label: "Local", hotkey: "1" },
  { name: "linear", label: "Linear", hotkey: "2" },
  { name: "cloudflare", label: "Cloudflare", hotkey: "3" },
  { name: "pull-requests", label: "Pull requests", hotkey: "4" },
];

type TabRow = { active: TabName; context: Context };

// Tabs on the left, the one action on the right, so Refresh doesn't read as a fifth tab. The active
// tab is the filled one: the primary look changes its fill and its text, not only its hue.
function tabRow($: Engine, ui: Ui, row: TabRow) {
  const { Box, Button } = ui;
  const { active, context } = row;
  return (
    <Box flexDirection="row" justifyContent="space-between" gap={1}>
      <Box flexDirection="row" gap={1}>
        {tabs.map((entry) => (
          <Button
            key={`tab:${entry.name}`}
            label={entry.label}
            hotkey={entry.hotkey}
            variant={entry.name === active ? "primary" : "secondary"}
            onPress={() => showTab($, entry.name, context)}
          />
        ))}
      </Box>
      <Button
        key="refresh"
        label="Refresh"
        hotkey="r"
        onPress={() => refreshTab($, active, context)}
      />
    </Box>
  );
}

function noteFor(
  records: readonly { subject: ExplanationSubject }[],
  subject: ExplanationSubject,
  key: string,
): string | null {
  const record = records.find((entry) => entry.subject === subject);
  return explanationNote(record as Parameters<typeof explanationNote>[0], key);
}

async function localBody($: Engine, ui: Ui) {
  const observation = await readLocal($);
  const records = await readExplanations($);
  const note =
    observation === null
      ? null
      : noteFor(records, "local", localObservationKey(observation));
  return localTab(
    ui,
    {
      observation,
      busy: await readLocalBusy($),
      result: await readLocalResult($),
      offer: localOffer(observation),
      note,
      now: await $.clock.now(),
    },
    {
      run: (action) => runLocal($, action),
      explain: () => explain($, "local"),
    },
  );
}

async function linearBody($: Engine, ui: Ui, context: Context) {
  const view = await readLinear($);
  const records = await readExplanations($);
  return linearTab(
    ui,
    {
      view,
      offer: linearOffer(view),
      note: noteFor(records, "linear", linearObservationKey(view)),
      now: await $.clock.now(),
    },
    {
      select: (text) => selectIssue($, text, context.sources),
      explain: () => explain($, "linear"),
    },
  );
}

async function cloudflareBody($: Engine, ui: Ui) {
  const view = await readCloudflare($);
  const records = await readExplanations($);
  return cloudflareTab(
    ui,
    {
      view,
      offer: cloudflareOffer(view),
      note: noteFor(records, "cloudflare", cloudflareObservationKey(view)),
      now: await $.clock.now(),
    },
    () => explain($, "cloudflare"),
  );
}

async function pullRequestsBody($: Engine, ui: Ui) {
  return pullRequestsTab(ui, {
    view: await readPullRequests($),
    cloudflare: await readCloudflare($),
    now: await $.clock.now(),
  });
}

function activeBody($: Engine, ui: Ui, row: TabRow) {
  if (row.active === "local") return localBody($, ui);
  if (row.active === "linear") return linearBody($, ui, row.context);
  if (row.active === "cloudflare") return cloudflareBody($, ui);
  return pullRequestsBody($, ui);
}

export async function detailsPane($: Engine, ui: Ui, context: Context) {
  const { Box } = ui;
  const row = { active: await readTab($), context };
  return (
    <Box flexDirection="column" gap={1}>
      {tabRow($, ui, row)}
      {await activeBody($, ui, row)}
    </Box>
  );
}
