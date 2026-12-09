import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "./reset-database.ts";

const deletedMessage =
  "Local data deleted. Run pnpm run dev, then pnpm run seed.";

let temporaryDirectory: string;
let statePath: string;
let siblingPath: string;
const servers: Server[] = [];

function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("No port.");
  return address.port;
}

function close(server: Server): Promise<void> {
  return new Promise((done) => {
    server.close(() => {
      done();
    });
  });
}

async function listen(): Promise<number> {
  const server = createServer();
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return portOf(server);
}

async function unusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = portOf(server);
  await close(server);
  return port;
}

beforeEach(() => {
  temporaryDirectory = mkdtempSync(join(tmpdir(), "narrowleaf-reset-"));
  statePath = join(temporaryDirectory, "state");
  siblingPath = join(temporaryDirectory, "e2e-test");
  mkdirSync(join(statePath, "v3"), { recursive: true });
  mkdirSync(siblingPath);
});

afterEach(async () => {
  for (const server of servers.splice(0)) await close(server);
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

describe("resetDatabase", () => {
  it("refuses while something is listening and deletes nothing", async () => {
    const port = await listen();
    const result = await resetDatabase({ port, statePath });
    expect(result).toEqual({
      exitCode: 1,
      message: "Stop the dev server first.",
    });
    expect(existsSync(statePath)).toBe(true);
  });

  it("deletes the state when nothing is listening and leaves its siblings alone", async () => {
    const port = await unusedPort();
    const result = await resetDatabase({ port, statePath });
    expect(result).toEqual({ exitCode: 0, message: deletedMessage });
    expect(existsSync(statePath)).toBe(false);
    expect(existsSync(siblingPath)).toBe(true);
  });

  it("deletes the state once the server that was listening has closed", async () => {
    const port = await listen();
    for (const server of servers.splice(0)) await close(server);
    const result = await resetDatabase({ port, statePath });
    expect(result).toEqual({ exitCode: 0, message: deletedMessage });
    expect(existsSync(statePath)).toBe(false);
  });

  it("says there is nothing to delete when the state is missing", async () => {
    const port = await unusedPort();
    const result = await resetDatabase({
      port,
      statePath: join(temporaryDirectory, "missing"),
    });
    expect(result).toEqual({
      exitCode: 0,
      message: "No local data to delete.",
    });
  });

  it("reports a delete failure with its code and doesn't throw", async () => {
    const port = await unusedPort();
    const result = await resetDatabase({
      port,
      statePath,
      remove: () =>
        Promise.reject(Object.assign(new Error("denied"), { code: "EACCES" })),
    });
    expect(result).toEqual({
      exitCode: 1,
      message: `Couldn't delete ${statePath}: EACCES.`,
    });
  });

  it("reports a stat failure other than a missing path", async () => {
    const port = await unusedPort();
    const file = join(temporaryDirectory, "a-file");
    writeFileSync(file, "");
    const underFile = join(file, "state");
    const result = await resetDatabase({ port, statePath: underFile });
    expect(result).toEqual({
      exitCode: 1,
      message: `Couldn't read ${underFile}: ENOTDIR.`,
    });
  });
});
