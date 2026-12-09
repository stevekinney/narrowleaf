// Fails when a tracked file or directory name breaks
// documentation/decisions/0011-kebab-case-names-and-full-words.md.
import { execFileSync } from "node:child_process";
import { problemsWithPath } from "../linting/naming-rules.ts";

function trackedPaths(): string[] {
  const output = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" });
  return output.split("\0").filter(Boolean);
}

const problems = new Set(trackedPaths().flatMap(problemsWithPath));

if (problems.size > 0) {
  console.error("These names break decision record 0011:\n");
  for (const problem of problems) console.error(`  ${problem}`);
  process.exitCode = 1;
}
