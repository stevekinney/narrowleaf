// Prepares a new checkout so its dev server can start: install dependencies, create the local
// secrets file from the example, and generate types. It starts no server and copies no local data
// (documentation/worktree-delivery-contract.md, W1). Worktrunk runs it as the `pre-start` hook.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkoutIdentity,
  hostnameFor,
  portlessNameFor,
} from "./worktree-dev/checkout.ts";
import { urlForName } from "./worktree-dev/portless.ts";

export type Step =
  | { kind: "run"; description: string; command: string; arguments: string[] }
  | { kind: "copy"; description: string; from: string; to: string };

export type PlanInputs = {
  /** The checkout's root. */
  root: string;
  exists: (path: string) => boolean;
  /** The major version of the `pnpm` on the path, or null if there is none. */
  pnpmMajor: number | null;
};

const requiredPnpmMajor = 12;
const variablesFolder = "applications/web";

/** pnpm 12 directly, or through Corepack when the global one is older. */
export function pnpmInvocation(pnpmMajor: number | null): {
  command: string;
  prefix: string[];
} {
  return pnpmMajor === requiredPnpmMajor
    ? { command: "pnpm", prefix: [] }
    : { command: "corepack", prefix: ["pnpm"] };
}

export function bootstrapPlan(inputs: PlanInputs): Step[] {
  const { command, prefix } = pnpmInvocation(inputs.pnpmMajor);
  const variables = join(inputs.root, variablesFolder, ".dev.vars");
  const steps: Step[] = [
    {
      kind: "run",
      description: "Install dependencies",
      command,
      arguments: [...prefix, "install", "--frozen-lockfile"],
    },
  ];
  if (!inputs.exists(variables)) {
    steps.push({
      kind: "copy",
      description: "Create applications/web/.dev.vars from the example",
      from: `${variables}.example`,
      to: variables,
    });
  }
  steps.push({
    kind: "run",
    description: "Generate types",
    command,
    arguments: [
      ...prefix,
      "--filter",
      "@narrowleaf/web",
      "run",
      "generate-types",
    ],
  });
  return steps;
}

function installedPnpmMajor(): number | null {
  const result = spawnSync("pnpm", ["--version"], { encoding: "utf8" });
  if (result.status !== 0) return null;
  const major = Number.parseInt(result.stdout.trim(), 10);
  return Number.isInteger(major) ? major : null;
}

function runStep(step: Step, root: string): boolean {
  console.log(`→ ${step.description}`);
  if (step.kind === "copy") {
    copyFileSync(step.from, step.to);
    return true;
  }
  const result = spawnSync(step.command, step.arguments, {
    cwd: root,
    stdio: "inherit",
    // A new checkout's hooks aren't installed yet, and `lefthook install` rewrites the shared hooks.
    env: { ...process.env, LEFTHOOK: "0" },
  });
  return result.status === 0;
}

function main(): void {
  const identity = checkoutIdentity();
  const plan = bootstrapPlan({
    root: identity.path,
    exists: existsSync,
    pnpmMajor: installedPnpmMajor(),
  });
  for (const step of plan) {
    if (!runStep(step, identity.path)) {
      console.error(`Failed: ${step.description}.`);
      process.exit(1);
    }
  }
  const address =
    urlForName(portlessNameFor(identity.slug)) ??
    `https://${hostnameFor(identity.slug)}`;
  console.log(
    `Ready. Start the server with: node scripts/worktree-dev.ts start\nIt will be at ${address}`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
