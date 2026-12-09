import { describe, expect, test } from "claude-code/testing";

import {
  describeLinear,
  hasRemainingWork,
  isIssueVerified,
  issueIdentifierFromBranch,
  normalizeIdentifier,
  parseCriteria,
  parseGrooming,
  parseIssue,
  withBlockerIssue,
} from "../library/linear-evidence";
import { emptyLinear } from "../library/state";
import type { IssueEvidence } from "../types";
import { groomedIssue, issue83, issue84 } from "./linear-fixtures";

function evidenceOf(json: unknown): IssueEvidence {
  const parsed = parseIssue(json);
  if (typeof parsed === "string") throw new Error(parsed);
  return parsed;
}

describe("which issue", () => {
  test("a branch names its issue only at the start or after a slash", () => {
    expect(issueIdentifierFromBranch("nl-54-next-actions-migration")).toBe(
      "NL-54",
    );
    expect(issueIdentifierFromBranch("steve/NL-7-thing")).toBe("NL-7");
    expect(issueIdentifierFromBranch("nl-540")).toBe("NL-540");
    expect(issueIdentifierFromBranch("branch-named-hostnames")).toBeNull();
    expect(issueIdentifierFromBranch("fix-nl-3-later")).toBeNull();
    expect(issueIdentifierFromBranch(null)).toBeNull();
  });

  test("a typed selection accepts NL-84, nl-84 and 84, and nothing else", () => {
    expect(normalizeIdentifier("NL-84")).toBe("NL-84");
    expect(normalizeIdentifier(" nl-84 ")).toBe("NL-84");
    expect(normalizeIdentifier("84")).toBe("NL-84");
    expect(normalizeIdentifier("eng-12")).toBe("ENG-12");
    expect(normalizeIdentifier("")).toBeNull();
    expect(normalizeIdentifier("NL-")).toBeNull();
    expect(normalizeIdentifier("84; rm -rf")).toBeNull();
  });

  test("a branch-derived issue is verified only when Linear’s branch name matches", () => {
    const evidence = evidenceOf(issue84);
    expect(isIssueVerified(evidence, "branch", "nl-84-local-tab")).toBe(true);
    expect(isIssueVerified(evidence, "branch", "nl-840-other")).toBe(true);
    expect(isIssueVerified(evidence, "branch", "nl-85-other")).toBe(false);
    expect(isIssueVerified(evidence, "branch", null)).toBe(false);
    expect(isIssueVerified(evidence, "selected", "anything")).toBe(true);
  });
});

describe("reading an issue", () => {
  test("NL-84 gives its blocker, pending grooming and criteria", () => {
    const evidence = evidenceOf(issue84);
    expect(evidence.identifier).toBe("NL-84");
    expect(evidence.blockers.map((blocker) => blocker.identifier)).toEqual([
      "NL-83",
    ]);
    expect(evidence.grooming.state).toBe("pending");
    expect(evidence.criteria.map((criterion) => criterion.isChecked)).toEqual([
      false,
      true,
      false,
    ]);
  });

  test("answers that are not issues are refused with a reason", () => {
    expect(parseIssue("nope")).toMatch(/other than an issue/);
    expect(parseIssue({ id: "NL-1" })).toMatch(/lacks/);
  });

  test("a blocker is open until its own issue says completed or canceled", () => {
    const [blocker] = evidenceOf(issue84).blockers;
    if (blocker === undefined) throw new Error("no blocker");
    expect(withBlockerIssue(blocker, issue83).isOpen).toBe(true);
    expect(withBlockerIssue(blocker, issue83).status).toBe("In Progress");
    expect(
      withBlockerIssue(blocker, {
        ...issue83,
        status: "Done",
        statusType: "completed",
      }).isOpen,
    ).toBe(false);
    expect(
      withBlockerIssue(blocker, {
        ...issue83,
        status: "Canceled",
        statusType: "canceled",
      }).isOpen,
    ).toBe(false);
    expect(withBlockerIssue(blocker, "unreadable").isOpen).toBe(true);
  });

  test("only a ticked box is evidence", () => {
    const criteria = parseCriteria(
      "## Acceptance criteria\n\n- [ ] one\n- [x] two\n- [X] three\n* [ ] four\nnot a box\n",
    );
    expect(criteria).toEqual([
      { text: "one", isChecked: false },
      { text: "two", isChecked: true },
      { text: "three", isChecked: true },
      { text: "four", isChecked: false },
    ]);
    expect(parseCriteria("no section here")).toEqual([]);
  });
});

describe("grooming freshness", () => {
  test("pending, missing and dated", () => {
    expect(
      parseGrooming(
        "## Groomed against\n\nPending grooming.",
        "2026-12-09T00:00:00Z",
      ).state,
    ).toBe("pending");
    expect(parseGrooming("## Other\n\nx", "2026-12-09T00:00:00Z").state).toBe(
      "missing",
    );
    const groomed = parseGrooming(
      "## Groomed against\n\nGroomed 2026-12-01 against abc.",
      "2026-12-01T09:00:00Z",
    );
    expect(groomed).toMatchObject({
      state: "groomed",
      groomedOn: "2026-12-01",
      isStale: false,
    });
  });

  test("an issue edited after its grooming date is flagged", () => {
    const evidence = evidenceOf(groomedIssue);
    expect(evidence.grooming.isStale).toBe(true);
  });
});

describe("what the tab says", () => {
  const evidence = evidenceOf(issue84);
  const withBlocker: IssueEvidence = {
    ...evidence,
    blockers: evidence.blockers.map((blocker) =>
      withBlockerIssue(blocker, issue83),
    ),
  };
  const view = {
    ...emptyLinear,
    evidence: withBlocker,
    observedAt: 1_000_000,
    isVerified: true,
  };

  test("unchecked criteria read unverified and a checked one says where it was checked", () => {
    const lines = describeLinear(view, 1_000_000);
    expect(lines?.criteria.map((criterion) => criterion.mark)).toEqual([
      "[ ] unverified",
      "[x] checked in Linear",
      "[ ] unverified",
    ]);
  });

  test("stale data is visibly dated", () => {
    const fresh = describeLinear(view, 1_000_000 + 10_000);
    expect(fresh?.isStale).toBe(false);
    const old = describeLinear(view, 1_000_000 + 20 * 60_000);
    expect(old?.isStale).toBe(true);
    expect(old?.freshness).toMatch(
      /1970-01-01T00:16:40.000Z.*20 min ago.*stale/,
    );
  });

  test("open blockers are listed with their status; a closed one is not", () => {
    expect(describeLinear(view, 1_000_000)?.blockers[0]?.text).toBe(
      "NL-83 Draw the above-prompt band and Details pane (In Progress)",
    );
    const closed = {
      ...view,
      evidence: {
        ...withBlocker,
        blockers: withBlocker.blockers.map((blocker) => ({
          ...blocker,
          isOpen: false,
        })),
      },
    };
    expect(describeLinear(closed, 1_000_000)?.blockers).toEqual([]);
    expect(
      hasRemainingWork({
        ...closed.evidence,
        criteria: [{ text: "x", isChecked: true }],
      }),
    ).toBe(false);
  });
});
