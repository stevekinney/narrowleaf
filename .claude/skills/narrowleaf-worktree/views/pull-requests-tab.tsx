import { describePullRequests } from "../library/pull-requests";
import type { CloudflareView, PullRequestView } from "../types";
import type { Ui } from "./elements";

export type PullRequestsTabModel = {
  view: PullRequestView;
  cloudflare: CloudflareView;
  now: number;
};

export function pullRequestsTab(ui: Ui, model: PullRequestsTabModel) {
  const { Box, Text, Link } = ui;
  const { view } = model;
  const lines = describePullRequests(view, model.cloudflare, model.now);
  return (
    <Box flexDirection="column">
      <Text weight="semibold">
        {view.repository === null
          ? "Pull requests"
          : `Pull requests in ${view.repository}`}
      </Text>
      <Text dimColor={!lines.isStale}>{lines.freshness}</Text>
      {view.isLoading ? <Text>Reading GitHub…</Text> : null}
      {lines.banner === null ? null : <Text>{lines.banner}</Text>}
      {view.observedAt !== null && lines.rows.length === 0 ? (
        <Text dimColor>No open pull requests.</Text>
      ) : null}
      {lines.rows.map((row) => (
        <Box key={`pull:${row.url}`} flexDirection="column" marginTop={1}>
          <Link href={row.url} label={row.heading} />
          {row.details.map((detail) => (
            <Text>{`  ${detail}`}</Text>
          ))}
        </Box>
      ))}
    </Box>
  );
}
