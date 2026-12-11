// @NL-123 in the prompt: suggestions while typing, and the issue's title, status and criteria
// attached for the model when the message is sent. Everything is read-only and best effort: a
// lookup that fails or runs long attaches nothing and never holds the prompt back.
import type {
  EngineInterface,
  PluginOptions,
  PromptSubmitInput,
  PromptSubmitResult,
  Register,
} from "claude-code";

import { issueIdentifierFromBranch } from "../../library/linear-evidence";
import { createSources } from "../../library/sources";
import { readCheckout, readLinear } from "../../library/state";
import { quotedDataNotice, quotedIssue } from "./issue-text";

type Hooks = Parameters<Register>[0];
type Engine = EngineInterface;

const maximumMentions = 3;
const lookupTimeoutMilliseconds = 8_000;
const mentionPattern = /(?<![\w@/])@(NL-\d{1,7})\b/gi;
const typedPattern = /^@NL-(\d{0,7})$/i;

async function candidates($: Engine): Promise<Candidate[]> {
  const linear = await readLinear($);
  const checkout = await readCheckout($);
  const list: Candidate[] = [];
  const add = (identifier: string | null, description: string) => {
    if (identifier === null) return;
    const upper = identifier.toUpperCase();
    if (list.some((entry) => entry.identifier === upper)) return;
    list.push({ identifier: upper, description });
  };
  const selection = linear.selection;
  const known = linear.evidence;
  if (selection?.origin === "selected") {
    add(selection.identifier, known?.title ?? "selected issue");
  }
  const branchIssue = issueIdentifierFromBranch(checkout?.branch ?? null);
  add(
    branchIssue,
    known?.identifier === branchIssue ? known.title : "this branch's issue",
  );
  if (selection?.origin === "branch")
    add(selection.identifier, "this branch's issue");
  return list;
}

export type Candidate = { identifier: string; description: string };

export type Row = { text: string; label: string; description: string };

/** The rows for `@NL-<typed>`: known issues that fit, then the number as typed. Pure. */
export function suggestionRows(
  typed: string,
  known: readonly Candidate[],
): Row[] {
  const fitting = known.filter((entry) =>
    entry.identifier.slice(3).startsWith(typed),
  );
  const rows = fitting.map((entry) => ({
    text: `@${entry.identifier} `,
    label: `@${entry.identifier}`,
    description: entry.description,
  }));
  const isListed = fitting.some((entry) => entry.identifier === `NL-${typed}`);
  if (typed !== "" && !isListed) {
    rows.push({
      text: `@NL-${typed} `,
      label: `@NL-${typed}`,
      description: "read from Linear when sent",
    });
  }
  return rows;
}

export function registerIssueMentions(on: Hooks, options: PluginOptions): void {
  on(
    "prompt.autocomplete",
    { token: /^@NL-\d{0,7}$/i },
    async ($, event, next) => {
      const base = await next(event);
      const typed = typedPattern.exec(event.token)?.[1] ?? "";
      const rows = suggestionRows(typed, await candidates($));
      return { suggestions: [...rows, ...base.suggestions] };
    },
  );

  on("prompt.submit", ($, event, next) =>
    attachMentionedIssues($, event, next, options),
  );
}

/** The body of the module's one unmatched prompt.submit hook. */
export async function attachMentionedIssues(
  $: Engine,
  event: PromptSubmitInput,
  next: (event: PromptSubmitInput) => Promise<PromptSubmitResult>,
  options: PluginOptions,
): Promise<PromptSubmitResult> {
  const blocks =
    event.command === undefined
      ? await attachments($, event.text, options)
      : [];
  if (blocks.length === 0) return next(event);
  return next({ ...event, context: [...(event.context ?? []), ...blocks] });
}

function mentioned(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(mentionPattern)) {
    if (match[1] !== undefined) found.add(match[1].toUpperCase());
  }
  return [...found].slice(0, maximumMentions);
}

async function lookup(
  $: Engine,
  options: PluginOptions,
  identifier: string,
): Promise<string | null> {
  const controller = new AbortController();
  try {
    const read = createSources($, options).linear.fetchIssue(identifier);
    // Aborting the sleep rejects it; that is the normal end of a lookup that finished in time.
    const timeout = $.clock
      .sleep(lookupTimeoutMilliseconds, { signal: controller.signal })
      .then(
        () => null,
        () => null,
      );
    const result = await Promise.race([read, timeout]);
    return result !== null && result.kind === "ok"
      ? quotedIssue(result.evidence)
      : null;
  } catch {
    return null;
  } finally {
    controller.abort();
  }
}

async function attachments(
  $: Engine,
  text: string,
  options: PluginOptions,
): Promise<string[]> {
  const identifiers = mentioned(text);
  if (identifiers.length === 0) return [];
  const found = await Promise.all(
    identifiers.map((identifier) => lookup($, options, identifier)),
  );
  const issues = found.filter((block): block is string => block !== null);
  return issues.length === 0
    ? []
    : [
        `The person mentioned these Linear issues. ${quotedDataNotice}\n\n${issues.join("\n\n")}`,
      ];
}
