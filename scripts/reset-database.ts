// Deletes this worktree's local dev data, but only while the dev server is stopped
// (documentation/decisions/0008-per-worktree-local-state.md).
import { rm, stat } from "node:fs/promises";
import { connect } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { derivePorts } from "./ports.ts";

type ResetOptions = {
  port: number;
  statePath: string;
  remove?: typeof rm;
};

type ResetResult = { exitCode: 0 | 1; message: string };

const probeTimeoutInMilliseconds = 500;

function isListening(host: string, port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({ host, port });
    const finish = (listening: boolean) => {
      socket.destroy();
      done(listening);
    };
    socket.setTimeout(probeTimeoutInMilliseconds);
    socket.once("connect", () => {
      finish(true);
    });
    socket.once("error", () => {
      finish(false);
    });
    socket.once("timeout", () => {
      finish(false);
    });
  });
}

function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    if (typeof error.code === "string") return error.code;
  }
  return "UNKNOWN";
}

export async function resetDatabase(
  options: ResetOptions,
): Promise<ResetResult> {
  const { port, statePath, remove = rm } = options;
  const listening = await Promise.all([
    isListening("127.0.0.1", port),
    isListening("::1", port),
  ]);
  if (listening.includes(true)) {
    return { exitCode: 1, message: "Stop the dev server first." };
  }

  try {
    await stat(statePath);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT")
      return { exitCode: 0, message: "No local data to delete." };
    return { exitCode: 1, message: `Couldn't read ${statePath}: ${code}.` };
  }

  try {
    await remove(statePath, { recursive: true, force: true });
  } catch (error) {
    return {
      exitCode: 1,
      message: `Couldn't delete ${statePath}: ${errorCode(error)}.`,
    };
  }
  return {
    exitCode: 0,
    message: "Local data deleted. Run pnpm run dev, then pnpm run seed.",
  };
}

async function runAsCommand(): Promise<void> {
  const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const result = await resetDatabase({
    port: derivePorts().dev,
    statePath: resolve(repositoryRoot, "applications/web/.wrangler/state"),
  });
  if (result.exitCode === 0) console.log(result.message);
  else console.error(result.message);
  process.exit(result.exitCode);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runAsCommand();
}
