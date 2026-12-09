// Which checkout the session works in, and which Linear issue it is about.
import type { EngineInterface } from "claude-code";

import type { CheckoutInfo, IssueSelection } from "../types";
import {
  issueIdentifierFromBranch,
  normalizeIdentifier,
} from "./linear-evidence";
import { resolveCheckout } from "./local-commands";
import {
  changeCheckout,
  changeLinear,
  emptyLinear,
  readCheckout,
} from "./state";

type Engine = EngineInterface;

export const selectionKey = (root: string): string =>
  `narrowleaf-worktree:selection:${root}`;

/**
 * Asks Git again, so a branch switched mid-session is noticed. When the checkout or its branch
 * changed, evidence read for the old branch is dropped and the new branch's issue is seeded.
 */
export async function refreshCheckout($: Engine): Promise<CheckoutInfo | null> {
  const before = await readCheckout($);
  const info = await resolveCheckout($);
  await changeCheckout($, () => info);
  const moved =
    before !== null &&
    info !== null &&
    (before.root !== info.root || before.branch !== info.branch);
  if (moved) {
    const selection = await selectionFor($, info);
    await changeLinear($, () => ({ ...emptyLinear, selection }));
  }
  return info;
}

/** Every refresh starts here, so none of them works from a branch the checkout has left. */
export async function currentCheckout($: Engine): Promise<CheckoutInfo | null> {
  return await refreshCheckout($);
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
  return info === null ? null : await selectionFor($, info);
}

async function selectionFor(
  $: Engine,
  info: CheckoutInfo,
): Promise<IssueSelection | null> {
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
