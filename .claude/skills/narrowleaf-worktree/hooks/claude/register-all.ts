// The four Claude-facing features. register.tsx calls registerClaudeFeatures once, and its existing
// session.start hook calls startClaudeFeatures: an event may have only one unmatched hook.
import type { EngineInterface, PluginOptions, Register } from "claude-code";

import {
  registerAcceptanceChecker,
  registerAcceptanceCheckerAtStart,
} from "./acceptance-checker";
import { registerIssueMentions } from "./issue-mentions";
import { registerIssuePrompt } from "./issue-prompt";
import {
  registerWorktreeTools,
  registerWorktreeToolsAtStart,
} from "./worktree-tools";

export function registerClaudeFeatures(
  on: Parameters<Register>[0],
  options: PluginOptions,
): void {
  registerWorktreeTools(on, options);
  registerIssuePrompt(on, options);
  registerIssueMentions(on, options);
  registerAcceptanceChecker(on, options);
}

export async function startClaudeFeatures($: EngineInterface): Promise<void> {
  await registerWorktreeToolsAtStart($);
  await registerAcceptanceCheckerAtStart($);
}
