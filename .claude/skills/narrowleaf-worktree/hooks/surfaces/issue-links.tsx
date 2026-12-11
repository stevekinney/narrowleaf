// NL-<number> in a message becomes a link to the issue in Linear. A reply's text is markdown, so it
// is rewritten in place and the engine still draws everything else. A person's prompt is plain
// text, so it is wrapped instead: a compact row of links goes under it.
import type { PluginOptions, Register } from "claude-code";

import { issueUrl, readFacts, selectedIssue } from "./worktree-facts";

// What a rewrite must leave alone comes first in the alternation, so it is consumed whole: fenced
// code (also one still open), inline code, an existing link and any URL. An id counts only when
// nothing word-like or path-like touches it, so `nl-84-branch` and `/NL-84` are not ids.
const tokens =
  /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/\S+|(?<![\w/-])NL-\d+(?![\w-])/g;

function isIssueId(token: string): boolean {
  return /^NL-\d+$/.test(token);
}

/** The markdown with each NL id outside code and links turned into a link. */
export function linkIssues(markdown: string): string {
  return markdown.replace(tokens, (token) =>
    isIssueId(token) ? `[${token}](${issueUrl(token)})` : token,
  );
}

/** The distinct ids in the text, in order. */
export function issueIds(text: string): string[] {
  const found = text.match(tokens) ?? [];
  return [...new Set(found.filter(isIssueId))];
}

export function registerIssueLinks(
  on: Parameters<Register>[0],
  _options: PluginOptions,
): void {
  on("ui.render", { component: "AssistantMessage" }, ($, e, next) => {
    const text = linkIssues(e.props.text);
    // Carries `isSummary` and `onScreen` on as received.
    return next(
      text === e.props.text ? e : { ...e, props: { ...e.props, text } },
    );
  });

  on("ui.render", { component: "UserMessage" }, async ($, e, next) => {
    const ids = issueIds(e.props.text);
    if (ids.length === 0) return next(e);
    const { Box, Text, Link } = $.ui.resolve(e);
    const row = await next(e);
    return (
      <Box flexDirection="column">
        {row}
        <Box flexDirection="row" gap={1}>
          <Text dimColor>Issues:</Text>
          {ids.map((id) => (
            <Link key={id} href={issueUrl(id)} label={id} />
          ))}
        </Box>
      </Box>
    );
  });

  on("ui.render", { component: "AgentRow" }, async ($, e, next) => {
    const identifier = selectedIssue((await readFacts($)).linear);
    if (identifier === null || e.props.label.includes(identifier)) {
      return next(e);
    }
    const label = `${e.props.label} · ${identifier}`;
    return next({ ...e, props: { ...e.props, label } });
  });
}
