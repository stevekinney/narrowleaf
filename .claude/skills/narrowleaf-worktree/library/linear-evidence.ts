// Reads a Linear issue into evidence: blockers, grooming freshness and criteria.
// Pure: `parseIssue` takes the JSON Linear's get_issue returned, and nothing here calls Linear.
import type {
  Blocker,
  Criterion,
  Grooming,
  IssueEvidence,
  LinearView,
} from "../types";
import { describeAge } from "./freshness";

const maximumGroomingCharacters = 600;

/** `nl-54-next-actions`, `steve/NL-54-x` and `nl-54` all name NL-54; `nl-540` is not NL-54. */
export function issueIdentifierFromBranch(
  branch: string | null,
): string | null {
  if (branch === null) return null;
  const match = /(?:^|\/)nl-(\d+)(?:-|$)/i.exec(branch);
  return match?.[1] === undefined ? null : `NL-${match[1]}`;
}

/** What a person types to select an issue: `NL-84`, `nl-84` or `84`. */
export function normalizeIdentifier(text: string): string | null {
  const match = /^\s*(?:([A-Za-z][A-Za-z0-9]{0,5})-)?(\d{1,7})\s*$/.exec(text);
  if (match?.[2] === undefined) return null;
  return `${(match[1] ?? "NL").toUpperCase()}-${match[2]}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  const isObject =
    typeof value === "object" && value !== null && !Array.isArray(value);
  return isObject ? (value as Record<string, unknown>) : null;
}

function text(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

function sectionOf(description: string, heading: string): string | null {
  const lines = description.split("\n");
  const start = lines.findIndex(
    (line) => line.trim().toLowerCase() === `## ${heading}`.toLowerCase(),
  );
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^## /.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}

/** Grooming evidence from the "Groomed against" section. Freshness needs a date in it. */
export function parseGrooming(
  description: string,
  updatedAt: string,
): Grooming {
  const section = sectionOf(description, "Groomed against");
  if (section === null || section === "") {
    return { state: "missing", text: "", groomedOn: null, isStale: false };
  }
  const bounded = section.slice(0, maximumGroomingCharacters);
  if (/^pending/i.test(section)) {
    return { state: "pending", text: bounded, groomedOn: null, isStale: false };
  }
  const dates = section.match(/\b20\d{2}-\d{2}-\d{2}\b/g) ?? [];
  const groomedOn = [...dates].sort().at(-1) ?? null;
  const isStale = groomedOn !== null && updatedAt.slice(0, 10) > groomedOn;
  return { state: "groomed", text: bounded, groomedOn, isStale };
}

/** Acceptance criteria are checkboxes. Only a ticked box counts as evidence; the rest are unverified. */
export function parseCriteria(description: string): Criterion[] {
  const section = sectionOf(description, "Acceptance criteria");
  if (section === null) return [];
  const criteria: Criterion[] = [];
  for (const line of section.split("\n")) {
    const match = /^\s*[-*] \[( |x|X)\]\s+(.*\S)\s*$/.exec(line);
    if (match?.[2] !== undefined) {
      criteria.push({ text: match[2], isChecked: match[1] !== " " });
    }
  }
  return criteria;
}

function blockersOf(issue: Record<string, unknown>): Blocker[] {
  const relations = asRecord(issue["relations"]);
  const list = relations?.["blockedBy"];
  if (!Array.isArray(list)) return [];
  const blockers: Blocker[] = [];
  // Every blocker is kept: one that is never looked up stays open with an unknown status.
  for (const entry of list) {
    const record = asRecord(entry);
    const identifier = record === null ? null : text(record, "id");
    if (record !== null && identifier !== null) {
      blockers.push({
        identifier,
        title: text(record, "title") ?? "",
        url: null,
        status: null,
        isOpen: true,
      });
    }
  }
  return blockers;
}

/** Linear's get_issue JSON to evidence, or why it is not an issue. */
export function parseIssue(json: unknown): IssueEvidence | string {
  const issue = asRecord(json);
  if (issue === null) return "Linear returned something other than an issue.";
  const identifier = text(issue, "id");
  const title = text(issue, "title");
  const url = text(issue, "url");
  const status = text(issue, "status");
  const updatedAt = text(issue, "updatedAt");
  if (
    identifier === null ||
    title === null ||
    url === null ||
    status === null ||
    updatedAt === null
  ) {
    return "The issue lacks its identifier, title, url, status or updatedAt.";
  }
  const description = text(issue, "description") ?? "";
  return {
    identifier,
    title,
    url,
    status,
    gitBranchName: text(issue, "gitBranchName"),
    updatedAt,
    blockers: blockersOf(issue),
    grooming: parseGrooming(description, updatedAt),
    criteria: parseCriteria(description),
  };
}

/** A blocker's own issue says whether it is still open. An unreadable one stays open. */
export function withBlockerIssue(blocker: Blocker, json: unknown): Blocker {
  const issue = asRecord(json);
  if (issue === null) return blocker;
  const status = text(issue, "status");
  const type = text(issue, "statusType");
  if (status === null || type === null) return blocker;
  return {
    ...blocker,
    status,
    url: text(issue, "url") ?? blocker.url,
    isOpen: type !== "completed" && type !== "canceled",
  };
}

/** A branch-derived issue is verified only when Linear's own branch name for it matches the branch. */
export function isIssueVerified(
  evidence: IssueEvidence,
  origin: "branch" | "selected",
  branch: string | null,
): boolean {
  if (origin === "selected") return true;
  if (branch === null || evidence.gitBranchName === null) return false;
  return branch.toLowerCase().startsWith(evidence.gitBranchName.toLowerCase());
}

export type LinearLines = {
  heading: string;
  freshness: string;
  isStale: boolean;
  blockers: { text: string; url: string | null; isOpen: boolean }[];
  grooming: string;
  criteria: { text: string; mark: string }[];
};

/** The words the Linear tab draws, from the stored view. Unchecked stays unchecked. */
export function describeLinear(
  view: LinearView,
  now: number,
): LinearLines | null {
  const { evidence } = view;
  if (evidence === null) return null;
  const age = describeAge(view.observedAt, now);
  const openBlockers = evidence.blockers.filter((blocker) => blocker.isOpen);
  const grooming = evidence.grooming;
  return {
    heading: `${evidence.identifier} ${evidence.title} (${evidence.status})`,
    freshness: `Observed ${age.text}`,
    isStale: age.isStale,
    blockers:
      openBlockers.length === 0
        ? []
        : openBlockers.map((blocker) => ({
            text: `${blocker.identifier} ${blocker.title}${blocker.status === null ? " (status unknown)" : ` (${blocker.status})`}`,
            url: blocker.url,
            isOpen: true,
          })),
    grooming: groomingLine(grooming),
    criteria: evidence.criteria.map((criterion) => ({
      text: criterion.text,
      mark: criterion.isChecked ? "[x] checked in Linear" : "[ ] unverified",
    })),
  };
}

function groomingLine(grooming: Grooming): string {
  if (grooming.state === "missing") return 'No "Groomed against" section.';
  if (grooming.state === "pending") return "Grooming pending.";
  const date = grooming.groomedOn ?? "date unknown";
  return grooming.isStale
    ? `Groomed ${date}, edited since: grooming may be stale.`
    : `Groomed ${date}.`;
}

export function linearObservationKey(view: LinearView): string {
  const { evidence } = view;
  return evidence === null
    ? "none"
    : `${evidence.identifier}@${evidence.updatedAt}#${String(view.observedAt ?? "")}`;
}

/** Remaining work for Explain: open blockers and unchecked criteria. */
export function hasRemainingWork(evidence: IssueEvidence): boolean {
  return (
    evidence.blockers.some((blocker) => blocker.isOpen) ||
    evidence.criteria.some((criterion) => !criterion.isChecked)
  );
}
