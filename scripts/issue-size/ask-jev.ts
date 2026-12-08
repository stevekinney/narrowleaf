// Sends the issue-size questions to TypeSafe's System One API with plain `fetch`, so the repository
// carries no SDK. A failed call is an error, never an answer.
import type { Answers } from "./decide.ts";
import {
  allQuestions,
  issueState,
  model,
  type IssueInput,
  type QuestionIdentifier,
} from "./questions.ts";

const endpoint = "https://api.typesafe.ai/v1/systemone";

export function buildRequest(issue: IssueInput, packagesInUse: string[]) {
  return {
    model,
    state: issueState(issue, packagesInUse),
    questions: allQuestions(),
  };
}

export type JevRequest = ReturnType<typeof buildRequest>;

type JevResponse = {
  model?: unknown;
  answers?: Record<string, { noul?: unknown } | undefined>;
};

function readAnswers(response: JevResponse): Answers {
  const identifiers = Object.keys(allQuestions()) as QuestionIdentifier[];
  const entries = identifiers.map((identifier) => {
    const noul = response.answers?.[identifier]?.noul;
    if (typeof noul !== "number") {
      throw new TypeError(`TypeSafe returned no answer for ${identifier}.`);
    }
    return [identifier, noul] as const;
  });
  return Object.fromEntries(entries) as Answers;
}

export async function askJev(
  request: JevRequest,
  apiKey: string,
): Promise<{ model: string; answers: Answers }> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    throw new Error(
      `TypeSafe answered ${String(response.status)}: ${await response.text()}`,
    );
  }
  const body = (await response.json()) as JevResponse;
  return { model: String(body.model), answers: readAnswers(body) };
}
