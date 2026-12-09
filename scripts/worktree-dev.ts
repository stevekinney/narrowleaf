// Starts, inspects and stops this checkout's dev server behind its branch-named HTTPS address
// (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
//
//   node scripts/worktree-dev.ts launch            foreground, Portless in front of the dev server
//   node scripts/worktree-dev.ts probe             does the named route answer the sign-in page?
//   node scripts/worktree-dev.ts start [--wait]    the same launch as a Pueue task
//   node scripts/worktree-dev.ts status [--json]   stopped, queued, paused, starting, ready, ...
//   node scripts/worktree-dev.ts logs [--follow]   the task's output
//   node scripts/worktree-dev.ts stop              stop this checkout's task only
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkoutIdentity } from "./worktree-dev/checkout.ts";
import {
  describeStatus,
  launchBlocker,
  launchInvocation,
  logsOperation,
  planLogs,
  probeOperation,
  startOperation,
  stopOperation,
  type Outcome,
} from "./worktree-dev/operations.ts";
import { observeCheckout } from "./worktree-dev/status.ts";

const defaultLogLines = 100;

function print(outcome: Outcome): never {
  const write = outcome.exitCode === 0 ? console.log : console.error;
  write(outcome.message);
  process.exit(outcome.exitCode);
}

async function launch(flags: string[]): Promise<never> {
  const identity = checkoutIdentity();
  if (process.env.PORTLESS === "0") {
    const direct = spawnSync("node", ["scripts/dev.ts"], { stdio: "inherit" });
    process.exit(direct.status ?? 1);
  }
  const blocker = await launchBlocker(identity, {
    insideTask: flags.includes("--task"),
  });
  if (blocker !== null) print({ exitCode: 1, message: blocker });
  const { command, arguments: invocation } = launchInvocation(identity);
  const result = spawnSync(command, invocation, {
    stdio: "inherit",
    cwd: identity.path,
  });
  process.exit(result.status ?? 1);
}

async function status(flags: string[]): Promise<never> {
  const observed = await observeCheckout(checkoutIdentity());
  if (flags.includes("--json")) {
    console.log(JSON.stringify(observed));
  } else {
    console.log(describeStatus(observed));
  }
  process.exit(observed.state === "unavailable" ? 1 : 0);
}

function logs(flags: string[]): never {
  const identity = checkoutIdentity();
  if (!flags.includes("--follow")) {
    print(logsOperation(identity, defaultLogLines));
  }
  const plan = planLogs(identity);
  if (plan.kind === "none") print({ exitCode: 1, message: plan.message });
  const result = spawnSync("pueue", ["follow", String(plan.id)], {
    stdio: "inherit",
  });
  process.exit(result.status ?? 1);
}

async function main(operation: string | undefined, flags: string[]) {
  const identity = checkoutIdentity();
  switch (operation) {
    case "launch":
      return launch(flags);
    case "probe":
      return print(await probeOperation(identity));
    case "start":
      return print(
        await startOperation(identity, { wait: flags.includes("--wait") }),
      );
    case "status":
      return status(flags);
    case "logs":
      return logs(flags);
    case "stop":
      return print(await stopOperation(identity));
    default:
      return print({
        exitCode: 1,
        message:
          "Usage: node scripts/worktree-dev.ts launch|probe|start|status|logs|stop",
      });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main(process.argv[2], process.argv.slice(3));
}
