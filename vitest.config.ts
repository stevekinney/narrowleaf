// Vitest runs the repository's own scripts in plain Node. The Worker's tests will run inside
// workerd as a separate project (documentation/decisions/0009-test-stack.md).
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["scripts/**/*.test.ts", "linting/**/*.test.ts"],
    environment: "node",
  },
});
