// Asks Jev whether an NL issue is small enough for the fast path to Ready.
// Reads {"identifier", "title", "description"} as JSON on standard input and prints the verdict,
// Jev's answers and the exact request as JSON. Needs TYPESAFE_API_KEY.
// See documentation/decisions/0031-small-issues-take-a-fast-path-to-ready.md.
import { text } from "node:stream/consumers";
import { askJev, buildRequest } from "./issue-size/ask-jev.ts";
import { decide } from "./issue-size/decide.ts";
import { packagesInUse } from "./issue-size/packages-in-use.ts";
import type { IssueInput } from "./issue-size/questions.ts";

function parseIssue(input: string): IssueInput {
  const issue = JSON.parse(input) as Partial<IssueInput>;
  if (
    typeof issue.identifier !== "string" ||
    typeof issue.title !== "string" ||
    typeof issue.description !== "string"
  ) {
    throw new TypeError(
      'Expected {"identifier", "title", "description"} as strings on standard input.',
    );
  }
  return {
    identifier: issue.identifier,
    title: issue.title,
    description: issue.description,
  };
}

const apiKey = process.env["TYPESAFE_API_KEY"];
if (!apiKey) {
  console.error("Set TYPESAFE_API_KEY to classify an issue.");
  process.exit(1);
}

const request = buildRequest(
  parseIssue(await text(process.stdin)),
  packagesInUse(),
);
const { model, answers } = await askJev(request, apiKey);
console.log(
  JSON.stringify({ ...decide(answers), model, answers, request }, null, 2),
);
