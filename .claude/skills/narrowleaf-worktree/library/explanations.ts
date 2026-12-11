// "Explain" actions: a one-shot prompt built from exactly the evidence on screen, sent only when
// the person presses a button. Redaction and bounds are applied here, before anything leaves the mod.
import type {
  CloudflareView,
  ExplanationRecord,
  ExplanationSubject,
  IssueEvidence,
  LinearView,
  LocalActionResult,
  LocalObservation,
} from "../types";
import {
  cloudflareObservationKey,
  describeCloudflare,
  failedSmoke,
} from "./cloudflare-evidence";
import { hasRemainingWork, linearObservationKey } from "./linear-evidence";
import { describeLocal, localObservationKey } from "./local-status";

export const maximumPromptCharacters = 3000;

const secretPatterns: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{16,}/g,
  /\blin_(?:api|oauth)_[A-Za-z0-9]{16,}/g,
  /\bcf[a-z]{1,3}_[A-Za-z0-9]{16,}/g,
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g,
  // A name that merely contains the word counts too: CLOUDFLARE_API_TOKEN, SESSION_SECRET, CF_API_KEY.
  /\b([A-Za-z0-9_-]*(?:token|secret|passw(?:or)?d|api[_-]?key|authorization)[A-Za-z0-9_-]*)\s*[:=]\s*\S+/gi,
];

/** Removes anything shaped like a credential. The prompt is built from this, never from raw text. */
export function redact(text: string): string {
  let result = text;
  for (const pattern of secretPatterns) {
    result = result.replace(pattern, (match: string, label?: string) =>
      typeof label === "string" ? `${label}=[redacted]` : "[redacted]",
    );
  }
  return result;
}

export function bound(
  text: string,
  limit: number = maximumPromptCharacters,
): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

const instruction =
  "Explain the evidence below in plain language, say what it does and does not prove, and suggest one next check. " +
  "Use only this evidence. Do not run commands, edit files or change anything.";

export type Explanation = {
  subject: ExplanationSubject;
  observationKey: string;
  prompt: string;
};

function assemble(title: string, lines: readonly string[]): string {
  return bound(redact(`${instruction}\n\n${title}\n${lines.join("\n")}`));
}

export function localExplanation(
  observation: LocalObservation,
  result: LocalActionResult | null,
): Explanation {
  const lines = describeLocal(observation);
  if (result !== null) {
    lines.push(
      `Last action: ${result.action} (${result.isOk ? "ok" : "failed"})`,
      result.output,
    );
  }
  return {
    subject: "local",
    observationKey: localObservationKey(observation),
    prompt: assemble("Local dev server evidence:", lines),
  };
}

function linearLines(evidence: IssueEvidence): string[] {
  const lines = [
    `${evidence.identifier} ${evidence.title} (${evidence.status})`,
  ];
  for (const blocker of evidence.blockers.filter((entry) => entry.isOpen)) {
    lines.push(
      `Open blocker: ${blocker.identifier} ${blocker.title} (${blocker.status ?? "status unknown"})`,
    );
  }
  lines.push(
    `Grooming: ${evidence.grooming.state}${evidence.grooming.isStale ? " (stale)" : ""}`,
  );
  for (const criterion of evidence.criteria.filter(
    (entry) => !entry.isChecked,
  )) {
    lines.push(`Unverified criterion: ${criterion.text}`);
  }
  return lines;
}

export function linearExplanation(view: LinearView): Explanation | null {
  if (view.evidence === null) return null;
  return {
    subject: "linear",
    observationKey: linearObservationKey(view),
    prompt: assemble(
      "Linear issue evidence (remaining work):",
      linearLines(view.evidence),
    ),
  };
}

export function cloudflareExplanation(
  view: CloudflareView,
  now: number,
): Explanation | null {
  if (failedSmoke(view.snapshot).length === 0) return null;
  const described = describeCloudflare(view, now);
  return {
    subject: "cloudflare",
    observationKey: cloudflareObservationKey(view),
    prompt: assemble("Cloudflare serving versions and smoke evidence:", [
      ...described.rows,
      ...described.historical,
    ]),
  };
}

export type ExplainOffer = {
  isOffered: boolean;
  label: string;
  reason: string;
};

/** Explain is offered only where there is something to explain. */
export function localOffer(observation: LocalObservation | null): ExplainOffer {
  const state = observation?.status.state;
  const isOffered = state === "failed" || state === "unavailable";
  return {
    isOffered,
    label: "Explain this failure",
    reason: "Nothing has failed.",
  };
}

export function linearOffer(view: LinearView): ExplainOffer {
  const isOffered = view.evidence !== null && hasRemainingWork(view.evidence);
  return {
    isOffered,
    label: "Explain remaining work",
    reason: "No remaining work is shown.",
  };
}

export function cloudflareOffer(view: CloudflareView): ExplainOffer {
  const isOffered = failedSmoke(view.snapshot).length > 0;
  return {
    isOffered,
    label: "Explain failed smoke",
    reason: "No failed smoke evidence is shown.",
  };
}

/** Says whether an earlier explanation still describes what is on screen. */
export function explanationNote(
  record: ExplanationRecord | undefined,
  currentKey: string,
): string | null {
  if (record === undefined) return null;
  const when = new Date(record.askedAt).toISOString();
  if (record.error !== null) {
    return `Explain asked at ${when} failed: ${record.error}. The evidence above is unchanged.`;
  }
  return record.observationKey === currentKey
    ? `Explain asked at ${when} about this observation; the answer is in the conversation.`
    : `Explain asked at ${when} about an older observation; ask again for this one.`;
}
