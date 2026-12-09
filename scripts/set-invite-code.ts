// Sets the NARROWLEAF_INVITE_CODE secret on the production Worker (or the preview one with
// --preview). The code is typed at a hidden prompt, asked for twice, and handed to Wrangler on
// its standard input, so it is never an argument, never in shell history and never printed
// (documentation/decisions/0028-sign-up-needs-an-invite-code.md).
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

type Target = { label: string; wranglerArguments: string[] };

type SetInviteCodeDependencies = {
  readHidden: (prompt: string) => Promise<string>;
  putSecret: (target: Target, code: string) => Promise<number>;
};

type SetInviteCodeResult = { exitCode: 0 | 1; message: string };

const minimumLength = 16;

const productionTarget: Target = {
  label: "production (narrowleaf)",
  wranglerArguments: ["--name", "narrowleaf"],
};

const previewTarget: Target = {
  label: "preview (narrowleaf-preview)",
  wranglerArguments: ["--env", "preview"],
};

export function targetFor(argumentList: string[]): Target {
  return argumentList.includes("--preview") ? previewTarget : productionTarget;
}

/** Returns what is wrong with a code, or `null` when it is acceptable. */
export function inviteCodeProblem(code: string): string | null {
  if (/\s/.test(code)) return "The invite code can't contain spaces.";
  if (code.length < minimumLength) {
    return `Use at least ${String(minimumLength)} characters.`;
  }
  return null;
}

export async function setInviteCode(
  target: Target,
  dependencies: SetInviteCodeDependencies,
): Promise<SetInviteCodeResult> {
  const first = await dependencies.readHidden("Invite code: ");
  const problem = inviteCodeProblem(first);
  if (problem !== null) return { exitCode: 1, message: problem };

  const second = await dependencies.readHidden("Type it again: ");
  if (second !== first) {
    return { exitCode: 1, message: "The two entries differ. Nothing was set." };
  }

  const exitCode = await dependencies.putSecret(target, first);
  if (exitCode !== 0) {
    return {
      exitCode: 1,
      message: `Wrangler exited with ${String(exitCode)}. The secret was not set.`,
    };
  }
  return {
    exitCode: 0,
    message: `Set NARROWLEAF_INVITE_CODE on ${target.label} (${String(first.length)} characters).`,
  };
}

/** Reads one line from the terminal without echoing it. */
function readHiddenFromTerminal(prompt: string): Promise<string> {
  return new Promise((done, fail) => {
    const input = process.stdin;
    let typed = "";
    const finish = () => {
      input.setRawMode(false);
      input.pause();
      input.off("data", onData);
      process.stdout.write("\n");
    };
    const onData = (chunk: Buffer) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          finish();
          fail(new Error("Cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          done(typed);
          return;
        }
        typed = character === "\u007f" ? typed.slice(0, -1) : typed + character;
      }
    };
    process.stdout.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

function putSecretWithWrangler(target: Target, code: string): Promise<number> {
  return new Promise((done, fail) => {
    const child = spawn(
      "pnpm",
      [
        "--filter",
        "@narrowleaf/web",
        "exec",
        "wrangler",
        "secret",
        "put",
        "NARROWLEAF_INVITE_CODE",
        ...target.wranglerArguments,
      ],
      { stdio: ["pipe", "inherit", "inherit"] },
    );
    child.once("error", fail);
    child.once("close", (exitCode) => {
      done(exitCode ?? 1);
    });
    child.stdin.end(code);
  });
}

async function runAsCommand(): Promise<void> {
  if (!process.stdin.isTTY) {
    console.error(
      "Run this in a terminal: the code is typed at a hidden prompt.",
    );
    process.exit(1);
  }
  const target = targetFor(process.argv.slice(2));
  console.log(`Setting the invite code on ${target.label}.`);
  try {
    const result = await setInviteCode(target, {
      readHidden: readHiddenFromTerminal,
      putSecret: putSecretWithWrangler,
    });
    if (result.exitCode === 0) console.log(result.message);
    else console.error(result.message);
    process.exit(result.exitCode);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Failed.");
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runAsCommand();
}
