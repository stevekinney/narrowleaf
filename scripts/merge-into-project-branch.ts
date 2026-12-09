// The only way an agent merges a pull request. It merges into a project branch and refuses
// everything else, including main, which waits for the owner
// (documentation/decisions/0040-agents-merge-into-project-branches-and-the-owner-merges-main.md).
// `gh pr merge` itself is denied in .claude/settings.json, so this script is the one path.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export type PullRequestSummary = {
  baseRefName: string;
  headRefName: string;
  state: string;
  isDraft: boolean;
  isCrossRepository: boolean;
};

export type MergePlan =
  | { allowed: true; method: "squash" | "merge" }
  | { allowed: false; reason: string };

type GitHubCommand = (
  argumentList: string[],
) => Promise<{ exitCode: number; output: string }>;

type MergeResult = { exitCode: 0 | 1; message: string };

const projectBranchPattern = /^project\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const pullRequestNumberPattern = /^[1-9]\d*$/;

/**
 * Decides whether a pull request may be merged by an agent, and how. An issue branch squashes
 * into its project branch. `main` merges into a project branch with a merge commit, so the
 * project branch never has to be rebased or force-pushed.
 */
export function planMerge(pullRequest: PullRequestSummary): MergePlan {
  if (!projectBranchPattern.test(pullRequest.baseRefName)) {
    return {
      allowed: false,
      reason: `${pullRequest.baseRefName} isn't a project branch. Only the owner merges into it.`,
    };
  }
  if (pullRequest.state !== "OPEN") {
    return { allowed: false, reason: "The pull request isn't open." };
  }
  if (pullRequest.isDraft) {
    return { allowed: false, reason: "The pull request is a draft." };
  }
  if (pullRequest.isCrossRepository) {
    return { allowed: false, reason: "The pull request comes from a fork." };
  }
  if (pullRequest.headRefName === "main") {
    return { allowed: true, method: "merge" };
  }
  if (projectBranchPattern.test(pullRequest.headRefName)) {
    return {
      allowed: false,
      reason: "A project branch can't merge into another project branch.",
    };
  }
  return { allowed: true, method: "squash" };
}

/**
 * Turns on auto-merge, so GitHub merges once the required checks pass and nobody polls them.
 * The ruleset on `project/**` still requires those checks.
 */
export async function mergeIntoProjectBranch(
  pullRequestNumber: string,
  run: GitHubCommand,
): Promise<MergeResult> {
  if (!pullRequestNumberPattern.test(pullRequestNumber)) {
    return { exitCode: 1, message: "Pass one pull request number." };
  }
  const view = await run([
    "pr",
    "view",
    pullRequestNumber,
    "--json",
    "baseRefName,headRefName,state,isDraft,isCrossRepository",
  ]);
  if (view.exitCode !== 0) {
    return {
      exitCode: 1,
      message: `Couldn't read the pull request: ${view.output}`,
    };
  }
  const plan = planMerge(JSON.parse(view.output) as PullRequestSummary);
  if (!plan.allowed) {
    return { exitCode: 1, message: `Not merged. ${plan.reason}` };
  }
  const flags = plan.method === "squash" ? ["--squash"] : ["--merge"];
  const merge = await run([
    "pr",
    "merge",
    pullRequestNumber,
    "--auto",
    ...flags,
  ]);
  if (merge.exitCode !== 0) {
    return { exitCode: 1, message: `Not merged. ${merge.output}` };
  }
  return {
    exitCode: 0,
    message: `Auto-merge is on for #${pullRequestNumber} (${plan.method}). GitHub merges it when the checks pass.`,
  };
}

function runGitHubCommand(
  argumentList: string[],
): Promise<{ exitCode: number; output: string }> {
  return new Promise((done, fail) => {
    const child = spawn("gh", argumentList, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
    });
    child.once("error", fail);
    child.once("close", (exitCode) => {
      done({ exitCode: exitCode ?? 1, output: output.trim() });
    });
  });
}

async function runAsCommand(): Promise<void> {
  const [pullRequestNumber = ""] = process.argv.slice(2);
  try {
    const result = await mergeIntoProjectBranch(
      pullRequestNumber,
      runGitHubCommand,
    );
    if (result.exitCode === 0) console.log(result.message);
    else console.error(result.message);
    process.exit(result.exitCode);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runAsCommand();
}
