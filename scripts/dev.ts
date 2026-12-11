// Starts the web application's dev server on this worktree's port.
import { spawnSync } from "node:child_process";
import { derivePorts } from "./ports.ts";
import { checkoutIdentity, hostnameFor } from "./worktree-dev/checkout.ts";

const { dev } = derivePorts();
console.log(`Narrowleaf dev server: http://localhost:${String(dev)}`);
console.log(
  `On its branch-named address instead: node scripts/worktree-dev.ts start  (https://${hostnameFor(checkoutIdentity().slug)})`,
);

const result = spawnSync(
  "pnpm",
  ["--filter", "@narrowleaf/web", "run", "dev"],
  { stdio: "inherit" },
);
process.exit(result.status ?? 1);
