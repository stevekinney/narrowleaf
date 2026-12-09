// Derives this worktree's ports from its path, so worktrees never collide
// (documentation/decisions/0008-per-worktree-local-state.md).
import { realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

type Ports = {
  dev: number;
  inspector: number;
  endToEnd: number;
  preview: number;
  previewUnguarded: number;
};

const fnvOffsetBasis = 2166136261;
const fnvPrime = 16777619;

function hashPath(path: string): number {
  let hash = fnvOffsetBasis;
  for (const byte of new TextEncoder().encode(path)) {
    hash = Math.imul(hash ^ byte, fnvPrime) >>> 0;
  }
  return hash;
}

export function portsForPath(path: string): Ports {
  const base = 5200 + (hashPath(path) % 700);
  return {
    dev: base,
    inspector: base + 4000,
    endToEnd: base + 1000,
    preview: base + 2000,
    previewUnguarded: base + 3000,
  };
}

export function derivePorts(): Ports {
  const worktreeRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  return portsForPath(realpathSync.native(worktreeRoot));
}

function printPorts(argument: string | undefined): void {
  const ports = derivePorts();
  if (argument === "--dev") console.log(ports.dev);
  else if (argument === "--end-to-end") console.log(ports.endToEnd);
  else if (argument === "--preview") console.log(ports.preview);
  else {
    console.log(
      [
        `dev=${String(ports.dev)}`,
        `inspector=${String(ports.inspector)}`,
        `end-to-end=${String(ports.endToEnd)}`,
        `preview=${String(ports.preview)}`,
      ].join(" "),
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  printPorts(process.argv[2]);
}
