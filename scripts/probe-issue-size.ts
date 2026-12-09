// Re-runs the issue-size probe cases against the live TypeSafe API and reports which landed on the
// expected path. Run it before changing a question, a threshold or the pinned model, and add the
// cases you meet in real grooming. Needs TYPESAFE_API_KEY. Cases in the "hold" set were never used
// for tuning; keep it that way.
// See documentation/decisions/0031-small-issues-take-a-fast-path-to-ready.md.
import { readFileSync } from "node:fs";
import { askJev, buildRequest } from "./issue-size/ask-jev.ts";
import { decide } from "./issue-size/decide.ts";
import { packagesInUse } from "./issue-size/packages-in-use.ts";
import type { IssueInput } from "./issue-size/questions.ts";

type ProbeCase = IssueInput & { set: "tune" | "hold"; expect: "fast" | "full" };

const apiKey = process.env["TYPESAFE_API_KEY"];
if (!apiKey) {
  console.error("Set TYPESAFE_API_KEY to run the probe cases.");
  process.exit(1);
}

const cases = JSON.parse(
  readFileSync(new URL("issue-size/probe-cases.json", import.meta.url), "utf8"),
) as ProbeCase[];

const packages = packagesInUse();
let misses = 0;
for (const probe of cases) {
  const { answers } = await askJev(buildRequest(probe, packages), apiKey);
  const { path, reasons } = decide(answers);
  const matched = path === probe.expect;
  if (!matched) misses += 1;
  console.log(
    `${matched ? "ok  " : "MISS"} ${probe.identifier} (${probe.set}) expected ${probe.expect}, got ${path}${reasons.length > 0 ? `: ${reasons.join("; ")}` : ""}`,
  );
}
console.log(
  `\n${String(cases.length - misses)} of ${String(cases.length)} matched.`,
);
if (misses > 0) process.exitCode = 1;
