import { previewForRevision } from "../library/cloudflare-evidence";
import { ageWords, describeAge } from "../library/freshness";
import type { CloudflareView, PullRequestRow, PullRequestView } from "../types";
import type { Ui } from "./elements";

export type PullRequestsTabModel = {
  view: PullRequestView;
  cloudflare: CloudflareView;
  now: number;
};

type Fact = { text: string; color: string };

function checksFact(row: PullRequestRow): Fact {
  const { checks } = row;
  if (checks === null) return { text: "checks not read yet", color: "subtle" };
  if (checks.headSha !== row.headSha) {
    return { text: "checks are for an older commit", color: "warning" };
  }
  if (row.readError !== null) {
    return { text: "checks: last read failed", color: "warning" };
  }
  if (checks.state === "failing") {
    return {
      text: `checks failing: ${checks.failing.join(", ")}`,
      color: "error",
    };
  }
  if (checks.state === "passing") {
    return { text: "checks passing", color: "success" };
  }
  if (checks.state === "pending") {
    return { text: "checks pending", color: "warning" };
  }
  return { text: "no checks", color: "subtle" };
}

function threadsFact(row: PullRequestRow): Fact | null {
  if (!row.isThreadCountComplete) {
    return { text: "counting threads…", color: "subtle" };
  }
  if (row.unresolvedThreads === 0) return null;
  return {
    text: `${String(row.unresolvedThreads)} unresolved ${row.unresolvedThreads === 1 ? "thread" : "threads"}`,
    color: "warning",
  };
}

function issueFact(row: PullRequestRow): Fact | null {
  if (row.issueIdentifier === null) return null;
  const status = row.issueStatus === null ? "?" : ` ${row.issueStatus}`;
  return { text: `${row.issueIdentifier}${status}`, color: "subtle" };
}

function previewFact(row: PullRequestRow, cloudflare: CloudflareView) {
  const preview = previewForRevision(cloudflare, row.headSha);
  if (preview === null) return null;
  return { text: `preview smoke ${preview.smoke}`, color: "subtle" };
}

function factsFor(row: PullRequestRow, cloudflare: CloudflareView): Fact[] {
  return [
    checksFact(row),
    threadsFact(row),
    issueFact(row),
    previewFact(row, cloudflare),
  ].filter((fact): fact is Fact => fact !== null);
}

export function pullRequestsTab(ui: Ui, model: PullRequestsTabModel) {
  const { Box, Text, Link } = ui;
  const { view, cloudflare, now } = model;
  const age =
    view.observedAt === null ? null : describeAge(view.observedAt, now);
  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="row" gap={1}>
        <Text weight="semibold">{view.repository ?? "Pull requests"}</Text>
        {view.observedAt === null ? (
          <Text dimColor>not read yet</Text>
        ) : (
          <Text
            color={
              age?.isStale === true || view.isBackedOff ? "warning" : undefined
            }
            dimColor={!(age?.isStale === true || view.isBackedOff)}
          >
            {`${view.isBackedOff ? "snapshot, " : ""}${ageWords(view.observedAt, now)}${age?.isStale === true ? ", stale" : ""}`}
          </Text>
        )}
      </Box>
      {view.isLoading ? <Text dimColor>Reading GitHub…</Text> : null}
      {view.message === null ? null : (
        <Text color="warning">{view.message}</Text>
      )}
      {view.observedAt !== null && view.rows.length === 0 ? (
        <Text dimColor>No open pull requests.</Text>
      ) : null}
      {view.rows.map((row) => (
        <Box key={`pull:${row.url}`} flexDirection="column">
          <Link
            href={row.url}
            label={`#${String(row.number)} ${row.isDraft ? "(draft) " : ""}${row.title}`}
          />
          <Box flexDirection="row" gap={1}>
            {factsFor(row, cloudflare).map((fact, index) => (
              <Text color={fact.color} dimColor={fact.color === "subtle"}>
                {index === 0 ? fact.text : `· ${fact.text}`}
              </Text>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
