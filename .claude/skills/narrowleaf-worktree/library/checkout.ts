// Which checkout the session works in, and which Linear issue it is about.
import type { EngineInterface } from "claude-code";

import type { CheckoutInfo, IssueSelection } from "../types";
import {
  issueIdentifierFromBranch,
  normalizeIdentifier,
} from "./linear-evidence";
import { resolveCheckout } from "./local-commands";
import { changeCheckout, changeLinear, readCheckout } from "./state";

type Engine = EngineInterface;

export const selectionKey = (root: string): string =>
  `narrowleaf-worktree:selection:${root}`;

export async function refreshCheckout($: Engine): Promise<CheckoutInfo | null> {
  const info = await resolveCheckout($);
  await changeCheckout($, () => info);
  return info;
}

export async function currentCheckout($: Engine): Promise<CheckoutInfo | null> {
  return (await readCheckout($)) ?? (await refreshCheckout($));
}

async function storedSelection(
  $: Engine,
  root: string,
): Promise<string | null> {
  const value = await $.store.get(selectionKey(root));
  return typeof value === "string" ? normalizeIdentifier(value) : null;
}

/** The explicitly selected issue wins; otherwise the one the branch name names; otherwise none. */
export async function currentSelection(
  $: Engine,
): Promise<IssueSelection | null> {
  const info = await currentCheckout($);
  if (info === null) return null;
  const selected = await storedSelection($, info.root);
  if (selected !== null) return { identifier: selected, origin: "selected" };
  const inferred = issueIdentifierFromBranch(info.branch);
  return inferred === null ? null : { identifier: inferred, origin: "branch" };
}

/** What the band can show before anything is fetched: the issue the branch names, unverified. */
export async function seedSelection($: Engine): Promise<void> {
  const selection = await currentSelection($);
  await changeLinear($, (view) =>
    view.evidence === null ? { ...view, selection } : view,
  );
}
