// The truth table that turns Jev's answers into a grooming path. Jev judges; this decides.
// See documentation/decisions/0031-small-issues-take-a-fast-path-to-ready.md.
import {
  disqualifyingQuestions,
  qualifyingQuestions,
  type DisqualifyingQuestion,
  type QualifyingQuestion,
  type QuestionIdentifier,
} from "./questions.ts";

/** Above this, a Noul reads as yes. */
export const yesThreshold = 0.7;
/** Below this, a Noul reads as no. Between the two, the question isn't settled. */
export const noThreshold = 0.3;

export type Answers = Record<QuestionIdentifier, number>;

export type Verdict = {
  path: "fast" | "full";
  /** The kinds of change Jev answered a clear yes to. */
  qualifiedBy: QualifyingQuestion[];
  /** Why the issue takes the full path. Empty on the fast path. */
  reasons: string[];
};

function readAs(probability: number): "yes" | "no" | "unsettled" {
  if (probability > yesThreshold) return "yes";
  if (probability < noThreshold) return "no";
  return "unsettled";
}

function disqualifyingReasons(answers: Answers): string[] {
  const identifiers = Object.keys(
    disqualifyingQuestions,
  ) as DisqualifyingQuestion[];
  return identifiers.flatMap((identifier) => {
    const reading = readAs(answers[identifier]);
    if (reading === "no") return [];
    return [`${identifier} is ${reading} (${answers[identifier].toFixed(2)})`];
  });
}

/**
 * Fast path only when at least one kind of small change is a clear yes and every disqualifier is a clear no.
 * Anything unsettled takes the full path.
 */
export function decide(answers: Answers): Verdict {
  const identifiers = Object.keys(qualifyingQuestions) as QualifyingQuestion[];
  const qualifiedBy = identifiers.filter(
    (identifier) => readAs(answers[identifier]) === "yes",
  );
  const reasons = disqualifyingReasons(answers);
  if (qualifiedBy.length === 0) {
    reasons.unshift("no kind of small change is a clear yes");
  }
  return { path: reasons.length === 0 ? "fast" : "full", qualifiedBy, reasons };
}
