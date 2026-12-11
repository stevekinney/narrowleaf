// Puts the selected issue in the system prompt so the model starts every turn knowing what the
// branch is for. Only a verified issue goes in; one that is merely guessed from the branch name
// would steer the model wrongly.
import type {
  EngineInterface,
  PluginOptions,
  PromptComposeInput,
  PromptComposeResult,
  Register,
} from "claude-code";

import { readLinear } from "../../library/state";
import { quotedDataNotice, quotedIssue } from "./issue-text";

type Hooks = Parameters<Register>[0];

export const issueSectionId = "narrowleaf-worktree:current-issue";

/** The body of the module's one unmatched prompt.compose hook. */
export async function composeIssueSection(
  $: EngineInterface,
  event: PromptComposeInput,
  next: (event: PromptComposeInput) => Promise<PromptComposeResult>,
): Promise<PromptComposeResult> {
  const composed = await next(event);
  const linear = await readLinear($);
  const evidence = linear.evidence;
  if (evidence === null || !linear.isVerified) return composed;
  const text = [
    "The person is working on this Linear issue in this checkout. Use it to judge what is in scope.",
    quotedDataNotice,
    quotedIssue(evidence),
  ].join("\n\n");
  const others = composed.sections.filter(
    (section) => section.id !== issueSectionId,
  );
  return {
    sections: [...others, { id: issueSectionId, text, scope: "session" }],
  };
}

export function registerIssuePrompt(on: Hooks, _options: PluginOptions): void {
  on("prompt.compose", ($, event, next) => composeIssueSection($, event, next));
}
