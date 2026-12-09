// The handlers that fetch and write observations. Rendering never calls these: events, commands and
// presses do. Each resource refreshes on its own; one failing never clears another's last snapshot.
import type { EngineInterface, PluginOptions } from "claude-code";

import type {
  ExplanationRecord,
  ExplanationSubject,
  LocalActionName,
  TabName,
} from "../types";
import {
  applyReading,
  notConfiguredView,
  readConfiguration,
} from "./cloudflare-evidence";
import { currentCheckout, currentSelection, selectionKey } from "./checkout";
import {
  cloudflareExplanation,
  linearExplanation,
  localExplanation,
  type Explanation,
} from "./explanations";
import { staleAfterMilliseconds } from "./freshness";
import { isIssueVerified, normalizeIdentifier } from "./linear-evidence";
import { messageOf, observeLocal, runLocalAction } from "./local-commands";
import { availableActions } from "./local-status";
import { refreshPullRequests } from "./pull-request-refresh";
import type { Context, Sources } from "./sources";
import {
  changeCloudflare,
  changeExplanations,
  changeLinear,
  changeLocal,
  changeLocalBusy,
  changeLocalResult,
  changeTab,
  emptyLinear,
  readCloudflare,
  readLinear,
  readLocal,
  readLocalBusy,
  readLocalResult,
  readPullRequests,
} from "./state";

type Engine = EngineInterface;

export async function refreshLocal($: Engine): Promise<void> {
  const info = await currentCheckout($);
  if (info === null) return;
  // An action in flight owns the busy flag; reading in the middle would re-enable its buttons.
  if ((await readLocalBusy($)) !== null) return;
  await changeLocalBusy($, () => "refresh");
  try {
    const observation = await observeLocal($, info.root);
    await changeLocal($, () => observation);
  } finally {
    await changeLocalBusy($, () => null);
  }
}

/**
 * Starts, stops or reads logs. The status is read again first and the action is refused unless the
 * fresh status allows it, so a stale pane can never ask the CLI for something it would refuse.
 */
export async function runLocal(
  $: Engine,
  action: LocalActionName,
): Promise<void> {
  const info = await currentCheckout($);
  if (info === null) return;
  if ((await readLocalBusy($)) !== null) return;
  await changeLocalBusy($, () => action);
  try {
    const fresh = await observeLocal($, info.root);
    await changeLocal($, () => fresh);
    const availability = availableActions(fresh.status, null)[action];
    if (!availability.isEnabled) {
      const at = await $.clock.now();
      await changeLocalResult($, () => ({
        action,
        at,
        isOk: false,
        output: `Not run: ${availability.reason}`,
      }));
      return;
    }
    const result = await runLocalAction($, info.root, action);
    await changeLocalResult($, () => result);
    if (action !== "logs") {
      const after = await observeLocal($, info.root);
      await changeLocal($, () => after);
    }
  } finally {
    await changeLocalBusy($, () => null);
  }
}

export async function selectIssue(
  $: Engine,
  text: string,
  sources: Sources,
): Promise<string | null> {
  const info = await currentCheckout($);
  if (info === null) return "There is no checkout to remember a selection for.";
  if (text.trim() === "") {
    await $.store.delete(selectionKey(info.root));
  } else {
    const identifier = normalizeIdentifier(text);
    if (identifier === null)
      return `"${text.trim()}" is not an issue identifier like NL-84.`;
    await $.store.set(selectionKey(info.root), identifier);
  }
  await refreshLinear($, sources);
  return null;
}

export async function refreshLinear(
  $: Engine,
  sources: Sources,
): Promise<void> {
  const info = await currentCheckout($);
  const selection = await currentSelection($);
  const previous = await readLinear($);
  if (selection === null) {
    await changeLinear($, () => ({ ...emptyLinear }));
    return;
  }
  const kept =
    previous.evidence?.identifier === selection.identifier
      ? previous
      : { ...emptyLinear };
  await changeLinear($, () => ({
    ...kept,
    selection,
    isLoading: true,
    error: null,
  }));
  const result = await sources.linear.fetchIssue(selection.identifier);
  // Someone may have selected another issue while this one was loading; that refresh owns the view.
  const latest = await currentSelection($);
  if (latest?.identifier !== selection.identifier) return;
  const now = await $.clock.now();
  await changeLinear($, () => {
    if (result.kind === "ok") {
      return {
        selection,
        evidence: result.evidence,
        isVerified: isIssueVerified(
          result.evidence,
          selection.origin,
          info?.branch ?? null,
        ),
        observedAt: now,
        error: null,
        isLoading: false,
      };
    }
    const error =
      result.kind === "not-found"
        ? `Linear has no issue ${selection.identifier}.`
        : result.reason;
    // A failed read keeps the last evidence and its date; a missing issue keeps nothing.
    const base = result.kind === "not-found" ? { ...emptyLinear } : kept;
    return {
      ...base,
      selection,
      error,
      isLoading: false,
      isVerified: result.kind === "not-found" ? false : kept.isVerified,
    };
  });
}

export async function refreshCloudflare(
  $: Engine,
  sources: Sources,
  options: PluginOptions,
): Promise<void> {
  const previous = await readCloudflare($);
  const configured = readConfiguration(options);
  if ("missing" in configured) {
    await changeCloudflare($, () =>
      notConfiguredView(previous, configured.missing),
    );
    return;
  }
  await changeCloudflare($, (view) => ({ ...view, isLoading: true }));
  let reading;
  try {
    reading = await sources.cloudflare.read(configured.configuration);
  } catch (error) {
    reading = { kind: "error" as const, reason: messageOf(error) };
  }
  const now = await $.clock.now();
  await changeCloudflare($, (view) => applyReading(view, reading, now));
}

export async function refreshTab(
  $: Engine,
  which: TabName,
  context: Context,
): Promise<void> {
  const { sources, options } = context;
  if (which === "local") return refreshLocal($);
  if (which === "linear") return refreshLinear($, sources);
  if (which === "cloudflare") return refreshCloudflare($, sources, options);
  // Pull requests lean on Linear and Cloudflare: refresh those first so the rows join fresh data.
  await refreshCloudflare($, sources, options);
  return refreshPullRequests($, sources);
}

const staleLocalMilliseconds = 10_000;

async function observedAtOf($: Engine, which: TabName): Promise<number | null> {
  if (which === "linear") return (await readLinear($)).observedAt;
  if (which === "cloudflare") return (await readCloudflare($)).observedAt;
  return (await readPullRequests($)).observedAt;
}

/** Fetches start from an explicit refresh or a visible stale view; a fresh one is left alone. */
export async function isStale($: Engine, which: TabName): Promise<boolean> {
  const now = await $.clock.now();
  if (which === "local") {
    const observation = await readLocal($);
    return (
      observation === null ||
      now - observation.receivedAt > staleLocalMilliseconds
    );
  }
  const observedAt = await observedAtOf($, which);
  return observedAt === null || now - observedAt > staleAfterMilliseconds;
}

export async function showTab(
  $: Engine,
  which: TabName,
  context: Context,
): Promise<void> {
  await changeTab($, () => which);
  if (await isStale($, which)) await refreshTab($, which, context);
}

async function explanationFor(
  $: Engine,
  subject: ExplanationSubject,
): Promise<Explanation | null> {
  if (subject === "local") {
    const observation = await readLocal($);
    const result = await readLocalResult($);
    return observation === null ? null : localExplanation(observation, result);
  }
  if (subject === "linear") return linearExplanation(await readLinear($));
  return cloudflareExplanation(await readCloudflare($), await $.clock.now());
}

/**
 * Sends one prompt, only because the person pressed Explain. A failed submit is recorded on the
 * explanation and nothing else: the observations stay exactly as the providers reported them.
 */
export async function explain(
  $: Engine,
  subject: ExplanationSubject,
): Promise<void> {
  const built = await explanationFor($, subject);
  if (built === null) return;
  const askedAt = await $.clock.now();
  const record = (error: string | null): ExplanationRecord => ({
    subject,
    observationKey: built.observationKey,
    askedAt,
    promptCharacters: built.prompt.length,
    error,
  });
  const keep = (next: ExplanationRecord) =>
    changeExplanations($, (list) => [
      ...list.filter((entry) => entry.subject !== subject),
      next,
    ]);
  await keep(record(null));
  // Not awaited: the prompt becomes a turn of its own, and a press must not wait out a model turn.
  $.prompt.submit({ text: built.prompt }).then(
    (result) =>
      result.drop === undefined
        ? undefined
        : keep(record(`The prompt was not accepted: ${result.drop}`)),
    (error: unknown) => keep(record(messageOf(error))),
  );
}
