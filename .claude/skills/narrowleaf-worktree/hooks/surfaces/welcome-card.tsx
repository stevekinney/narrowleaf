// The terminal's welcome gets a compact worktree card under the engine's own logo, and the empty
// prompt's example line names the selected issue.
import type { PluginOptions, Register } from "claude-code";

import { readFacts, selectedIssue, type WorktreeFacts } from "./worktree-facts";

export function placeholderText(identifier: string | null): string | null {
  return identifier === null ? null : `Ask about ${identifier}…`;
}

/** The card's lines. Pull requests that were never read say so; they are not "0 open". */
export function cardLines(facts: WorktreeFacts): string[] {
  const lines: string[] = [];
  lines.push(`Branch  ${facts.checkout?.branch ?? "unknown"}`);
  const status = facts.local?.status;
  if (status === undefined) lines.push("Local   not read yet");
  else {
    const address =
      status.httpsUrl === undefined ? "" : ` · ${status.httpsUrl}`;
    lines.push(`Local   ${status.state}${address}`);
  }
  const identifier = selectedIssue(facts.linear);
  if (identifier === null) lines.push("Issue   none selected");
  else {
    const issueStatus = facts.linear.evidence?.status;
    lines.push(
      `Issue   ${identifier}${issueStatus === undefined ? "" : ` · ${issueStatus}`}`,
    );
  }
  const { observedAt, rows } = facts.pullRequests;
  const open = rows.length;
  lines.push(
    `PRs     ${observedAt === null ? "not read yet" : `${String(open)} open`}`,
  );
  return lines;
}

export function registerWelcomeCard(
  on: Parameters<Register>[0],
  _options: PluginOptions,
): void {
  on("ui.render", { component: "Welcome" }, async ($, e, next) => {
    // A copy of the header (resume preview, export) keeps the engine's drawing.
    if (!e.props.isLive) return next(e);
    const facts = await readFacts($);
    if (facts.checkout === null && facts.local === null) return next(e);
    const { Box, Text } = $.ui.resolve(e);
    const logo = await next(e);
    return (
      <Box flexDirection="column">
        {logo}
        <Box flexDirection="column" paddingX={1}>
          {cardLines(facts).map((line) => (
            <Text key={line} dimColor>
              {line}
            </Text>
          ))}
        </Box>
      </Box>
    );
  });

  on("ui.render", { component: "Placeholder" }, async ($, e, next) => {
    const text = placeholderText(selectedIssue((await readFacts($)).linear));
    if (text === null) return next(e);
    return next({ ...e, props: { ...e.props, text } });
  });
}
