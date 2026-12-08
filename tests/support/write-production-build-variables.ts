// Overwrites the built `.dev.vars` that `vite preview` reads, so a developer's own file never decides
// what a production-build test sees. Usage: node write-production-build-variables.ts guarded|unguarded
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const contents = {
  guarded: "NARROWLEAF_DEV_USER=dev-alex\n",
  unguarded: "# No variables.\n",
};

const variant = process.argv[2];
if (variant !== "guarded" && variant !== "unguarded") {
  console.error("Usage: write-production-build-variables.ts guarded|unguarded");
  process.exit(2);
}

writeFileSync(
  join(import.meta.dirname, "../../applications/web/build/server/.dev.vars"),
  contents[variant],
);
