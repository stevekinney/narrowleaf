import { describe, expect, it } from "vitest";
import {
  mergeIntoProjectBranch,
  planMerge,
  type PullRequestSummary,
} from "./merge-into-project-branch.ts";

function pullRequest(
  overrides: Partial<PullRequestSummary> = {},
): PullRequestSummary {
  return {
    baseRefName: "project/capture-to-focus",
    headRefName: "nl-12-add-shortcut",
    state: "OPEN",
    isDraft: false,
    isCrossRepository: false,
    ...overrides,
  };
}

function fakeGitHub(summary: PullRequestSummary) {
  const calls: string[][] = [];
  const run = (argumentList: string[]) => {
    calls.push(argumentList);
    const output = argumentList[1] === "view" ? JSON.stringify(summary) : "";
    return Promise.resolve({ exitCode: 0, output });
  };
  return { calls, run };
}

describe("planMerge", () => {
  it("squashes an issue branch into a project branch", () => {
    expect(planMerge(pullRequest())).toEqual({
      allowed: true,
      method: "squash",
    });
  });

  it("merges main into a project branch with a merge commit", () => {
    expect(planMerge(pullRequest({ headRefName: "main" }))).toEqual({
      allowed: true,
      method: "merge",
    });
  });

  it("refuses main, and any base that isn't a project branch", () => {
    for (const baseRefName of [
      "main",
      "release",
      "project/",
      "project/Bad Name",
    ]) {
      expect(planMerge(pullRequest({ baseRefName }))).toMatchObject({
        allowed: false,
      });
    }
  });

  it("refuses a project branch merging into another one", () => {
    expect(
      planMerge(pullRequest({ headRefName: "project/other-project" })),
    ).toMatchObject({ allowed: false });
  });

  it("refuses a closed, draft or forked pull request", () => {
    for (const overrides of [
      { state: "MERGED" },
      { isDraft: true },
      { isCrossRepository: true },
    ]) {
      expect(planMerge(pullRequest(overrides))).toMatchObject({
        allowed: false,
      });
    }
  });
});

describe("mergeIntoProjectBranch", () => {
  it("turns on auto-merge for an issue branch", async () => {
    const github = fakeGitHub(pullRequest());
    const result = await mergeIntoProjectBranch("42", github.run);
    expect(result.exitCode).toBe(0);
    expect(github.calls.at(-1)).toEqual([
      "pr",
      "merge",
      "42",
      "--auto",
      "--squash",
    ]);
  });

  it("never merges a pull request into main", async () => {
    const github = fakeGitHub(pullRequest({ baseRefName: "main" }));
    const result = await mergeIntoProjectBranch("42", github.run);
    expect(result.exitCode).toBe(1);
    expect(github.calls.some((call) => call[1] === "merge")).toBe(false);
  });

  it("refuses anything but a plain pull request number", async () => {
    const github = fakeGitHub(pullRequest());
    for (const value of [
      "",
      "0",
      "-1",
      "42 --admin",
      "https://github.com/x/y/pull/1",
    ]) {
      const result = await mergeIntoProjectBranch(value, github.run);
      expect(result.exitCode).toBe(1);
    }
    expect(github.calls).toHaveLength(0);
  });
});
