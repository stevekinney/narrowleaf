import { describe, expect, it } from "vitest";
import { bootstrapPlan, pnpmInvocation } from "./worktree-bootstrap.ts";

const root = "/work/topic";
const withVariables = (exists: boolean, pnpmMajor: number | null = 12) =>
  bootstrapPlan({ root, exists: () => exists, pnpmMajor });

describe("pnpmInvocation", () => {
  it("uses pnpm when it is version 12", () => {
    expect(pnpmInvocation(12)).toEqual({ command: "pnpm", prefix: [] });
  });

  it.each([10, null])("goes through Corepack for pnpm %s", (major) => {
    expect(pnpmInvocation(major)).toEqual({
      command: "corepack",
      prefix: ["pnpm"],
    });
  });
});

describe("bootstrapPlan", () => {
  it("installs from the lockfile, copies the example and generates types, in that order", () => {
    const plan = withVariables(false);
    expect(plan.map((step) => step.description)).toEqual([
      "Install dependencies",
      "Create applications/web/.dev.vars from the example",
      "Generate types",
    ]);
    expect(plan[0]).toMatchObject({
      command: "pnpm",
      arguments: ["install", "--frozen-lockfile"],
    });
    expect(plan[1]).toEqual({
      kind: "copy",
      description: "Create applications/web/.dev.vars from the example",
      from: `${root}/applications/web/.dev.vars.example`,
      to: `${root}/applications/web/.dev.vars`,
    });
  });

  it("never overwrites an existing .dev.vars", () => {
    const kinds = withVariables(true).map((step) => step.kind);
    expect(kinds).toEqual(["run", "run"]);
  });

  it("uses Corepack for every command when the global pnpm is older", () => {
    const runs = withVariables(true, 10).filter((step) => step.kind === "run");
    expect(runs.map((step) => step.command)).toEqual(["corepack", "corepack"]);
    expect(runs.every((step) => step.arguments[0] === "pnpm")).toBe(true);
  });

  it("starts nothing and copies no local state", () => {
    const text = JSON.stringify(withVariables(false));
    expect(text).not.toContain(".wrangler");
    expect(text).not.toContain("worktree-dev");
  });
});
