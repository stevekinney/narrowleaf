import { matchEvidence } from "../library/cloudflare-evidence";
import type { ExplainOffer } from "../library/explanations";
import { ageWords } from "../library/freshness";
import type { CloudflareSnapshot, CloudflareView } from "../types";
import type { Ui } from "./elements";

export type CloudflareTabModel = {
  view: CloudflareView;
  offer: ExplainOffer;
  note: string | null;
  now: number;
};

const problem: Partial<Record<CloudflareView["status"], string>> = {
  "not-configured": "Set the Cloudflare environment to preview or production.",
  unwired: "No Cloudflare reader in this build.",
  unauthenticated: "wrangler isn't signed in. Run `wrangler login`.",
  throttled: "Cloudflare is throttling reads; showing the last snapshot.",
  error: "Couldn't read Cloudflare; showing the last snapshot.",
};

function since(at: string | null, now: number): string {
  if (at === null) return "";
  const time = Date.parse(at);
  return Number.isNaN(time) ? "" : ` · ${ageWords(time, now)}`;
}

function snapshotBlock(ui: Ui, snapshot: CloudflareSnapshot, now: number) {
  const { Box, Text } = ui;
  const evidence = matchEvidence(snapshot);
  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        <Text weight="semibold">Serving</Text>
        {evidence.versions.length === 0 ? (
          <Text dimColor>No deployment found.</Text>
        ) : null}
        {evidence.versions.map((entry) => (
          <Box flexDirection="row" gap={1}>
            <Text tabular>{`${String(entry.version.percentage)}%`}</Text>
            <Text mono>{entry.version.versionId.slice(0, 8)}</Text>
            <Text dimColor>{since(entry.version.createdAt, now).slice(3)}</Text>
            <Text
              color={
                entry.smoke === "pass"
                  ? "success"
                  : entry.smoke === "fail"
                    ? "error"
                    : undefined
              }
              dimColor={entry.smoke === "unknown"}
            >
              {`smoke ${entry.smoke}`}
            </Text>
          </Box>
        ))}
      </Box>
      {snapshot.deployments.length === 0 ? null : (
        <Box flexDirection="column">
          <Text weight="semibold">Recent deployments</Text>
          {snapshot.deployments.slice(0, 3).map((deployment) => (
            <Box flexDirection="row" gap={1}>
              <Text mono>{deployment.id.slice(0, 8)}</Text>
              <Text dimColor>{since(deployment.createdAt, now).slice(3)}</Text>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}

export function cloudflareTab(
  ui: Ui,
  model: CloudflareTabModel,
  explain: () => unknown,
) {
  const { Box, Text, Button } = ui;
  const { view, now } = model;
  const found = problem[view.status];
  // With no snapshot there is no "last snapshot" to fall back on: say only what failed.
  const message =
    view.snapshot === null && found !== undefined
      ? found.replace(/; showing the last snapshot\./, ".")
      : found;
  return (
    <Box flexDirection="column" gap={1}>
      {view.snapshot === null ? null : (
        <Box flexDirection="row" gap={1}>
          <Text weight="semibold">{view.snapshot.worker}</Text>
          <Text dimColor>{view.snapshot.environment}</Text>
          {view.observedAt === null ? null : (
            <Text dimColor>{ageWords(view.observedAt, now)}</Text>
          )}
        </Box>
      )}
      {view.isLoading ? <Text dimColor>Reading Cloudflare…</Text> : null}
      {message === undefined ? null : (
        <Box flexDirection="column">
          <Text color={view.status === "not-configured" ? "warning" : "error"}>
            {message}
          </Text>
          {view.message === null ? null : <Text dimColor>{view.message}</Text>}
        </Box>
      )}
      {view.snapshot === null ? null : snapshotBlock(ui, view.snapshot, now)}
      {model.offer.isOffered ? (
        <Box flexDirection="row">
          <Button
            key="cloudflare:explain"
            label={model.offer.label}
            hotkey="e"
            onPress={explain}
          />
        </Box>
      ) : null}
      {model.note === null ? null : <Text dimColor>{model.note}</Text>}
    </Box>
  );
}
