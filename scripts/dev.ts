// Starts the web application's dev server on this worktree's port.
import { spawnSync } from "node:child_process";
import { derivePorts } from "./ports.ts";

const { dev } = derivePorts();
console.log(`Narrowleaf dev server: http://localhost:${String(dev)}`);

const result = spawnSync(
  "pnpm",
  ["--filter", "@narrowleaf/web", "run", "dev"],
  { stdio: "inherit" },
);
process.exit(result.status ?? 1);
