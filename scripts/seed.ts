// Adds the sample tasks to the development user's Inbox by posting to the running dev server's
// development-only seed route (documentation/decisions/0042-adopt-the-development-user-on-named-local-hosts.md,
// documentation/decisions/0008-per-worktree-local-state.md).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import { derivePorts } from "./ports.ts";

type SeedOptions = {
  port: number;
  developmentUserName: string | null;
  fetchImplementation?: typeof fetch;
};

type SeedResult = { exitCode: 0 | 1; message: string };

const requestTimeoutInMilliseconds = 5000;

export function readDevelopmentUserName(path: string): string | null {
  let contents: string;
  try {
    contents = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  const name = parseEnv(contents)["NARROWLEAF_DEV_USER"]?.trim();
  return name === undefined || name === "" ? null : name;
}

function readSeededCount(body: unknown): number | null {
  if (typeof body !== "object" || body === null || !("seeded" in body)) {
    return null;
  }
  return typeof body.seeded === "number" ? body.seeded : null;
}

async function readBody(response: Response): Promise<{ body: unknown } | null> {
  try {
    const body: unknown = await response.json();
    return { body };
  } catch {
    return null;
  }
}

function unexpectedAnswer(status: string): SeedResult {
  return {
    exitCode: 1,
    message: `The dev server answered ${status}. Check NARROWLEAF_DEV_USER in applications/web/.dev.vars, then restart pnpm run dev.`,
  };
}

export async function seedDevelopmentUser(
  options: SeedOptions,
): Promise<SeedResult> {
  const { port, developmentUserName, fetchImplementation = fetch } = options;
  if (developmentUserName === null) {
    return {
      exitCode: 1,
      message: "Set NARROWLEAF_DEV_USER in applications/web/.dev.vars first.",
    };
  }

  const origin = `http://localhost:${String(port)}`;
  const signal = AbortSignal.timeout(requestTimeoutInMilliseconds);
  let response: Response;
  try {
    response = await fetchImplementation(`${origin}/development/seed`, {
      method: "POST",
      headers: { Origin: origin },
      redirect: "manual",
      signal,
    });
  } catch {
    return {
      exitCode: 1,
      message: "Start the dev server with pnpm run dev first.",
    };
  }

  const status = String(response.status);
  if (response.status !== 200) return unexpectedAnswer(status);

  const read = await readBody(response);
  if (read === null) {
    return {
      exitCode: 1,
      message: `The dev server answered ${status}, but the reply couldn't be read.`,
    };
  }
  const seeded = readSeededCount(read.body);
  if (seeded === null) return unexpectedAnswer(status);
  return {
    exitCode: 0,
    message: `Added ${String(seeded)} tasks to ${developmentUserName}'s Inbox.`,
  };
}

async function runAsCommand(): Promise<void> {
  const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const result = await seedDevelopmentUser({
    port: derivePorts().dev,
    developmentUserName: readDevelopmentUserName(
      resolve(repositoryRoot, "applications/web/.dev.vars"),
    ),
  });
  if (result.exitCode === 0) console.log(result.message);
  else console.error(result.message);
  process.exit(result.exitCode);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runAsCommand();
}
