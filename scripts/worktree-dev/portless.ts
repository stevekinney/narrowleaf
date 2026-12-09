// Reads Portless: its routes, URLs and certificate, and which checkout a route's process belongs to
// (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Route = {
  hostname: string;
  url: string;
  port: number;
  /** 0 for a static alias, which can't prove who owns it. */
  pid: number;
  registeredAt: number;
};

export type RunResult = { status: number | null; stdout: string };
export type Runner = (command: string, commandArguments: string[]) => RunResult;

export const runCommand: Runner = (command, commandArguments) => {
  const result = spawnSync(command, commandArguments, { encoding: "utf8" });
  return { status: result.status, stdout: result.stdout };
};

/** The Portless this checkout installed, so every checkout uses the version it pinned. */
export function portlessBinary(): string {
  return resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../node_modules/.bin/portless",
  );
}

type Unknown = Record<string, unknown>;

function isRecord(value: unknown): value is Unknown {
  return typeof value === "object" && value !== null;
}

function toRoute(value: unknown): Route | null {
  if (!isRecord(value)) return null;
  const { hostname, url, port, pid, registeredAt } = value;
  if (
    typeof hostname !== "string" ||
    typeof url !== "string" ||
    typeof port !== "number" ||
    typeof pid !== "number"
  ) {
    return null;
  }
  return {
    hostname,
    url,
    port,
    pid,
    registeredAt: typeof registeredAt === "number" ? registeredAt : 0,
  };
}

/** The routes in `portless list --json`, or null when the text isn't that. */
export function parseRoutes(text: string): Route[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.routes)) return null;
  const routes = parsed.routes.map(toRoute);
  return routes.every((route) => route !== null) ? routes : null;
}

export type RouteList =
  { ok: true; routes: Route[] } | { ok: false; reason: string };

export function listRoutes(run: Runner = runCommand): RouteList {
  const result = run(portlessBinary(), ["list", "--json"]);
  if (result.status !== 0) {
    return { ok: false, reason: "Portless couldn't list its routes." };
  }
  const routes = parseRoutes(result.stdout);
  if (routes === null) {
    return { ok: false, reason: "Portless answered something unexpected." };
  }
  return { ok: true, routes };
}

/** The URL Portless serves a name at, without worktree prefixes, or null when it can't say. */
export function urlForName(
  name: string,
  run: Runner = runCommand,
): string | null {
  const result = run(portlessBinary(), [
    "get",
    name,
    "--no-worktree",
    "--json",
  ]);
  if (result.status !== 0) return null;
  try {
    const parsed: unknown = JSON.parse(result.stdout);
    return isRecord(parsed) && typeof parsed.url === "string"
      ? parsed.url
      : null;
  } catch {
    return null;
  }
}

/** The certificate authority file Portless signs its certificates with, or null. */
export function certificateAuthorityPath(
  run: Runner = runCommand,
): string | null {
  const result = run(portlessBinary(), ["env", "--json"]);
  if (result.status !== 0) return null;
  try {
    const parsed: unknown = JSON.parse(result.stdout);
    const path = isRecord(parsed) ? parsed.NODE_EXTRA_CA_CERTS : undefined;
    return typeof path === "string" ? path : null;
  } catch {
    return null;
  }
}

/** The working directory of a process, from `lsof`, or null when it can't be read. */
export function workingDirectoryOf(
  pid: number,
  run: Runner = runCommand,
): string | null {
  if (pid <= 0) return null;
  const result = run("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]);
  if (result.status !== 0) return null;
  const line = result.stdout.split("\n").find((entry) => entry.startsWith("n"));
  return line === undefined ? null : line.slice(1);
}
