// Vitest runs the repository's own scripts in plain Node and the Worker's tests inside workerd
// (documentation/decisions/0009-test-stack.md).
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "scripts",
          include: ["scripts/**/*.test.ts", "linting/**/*.test.ts"],
          environment: "node",
        },
      },
      "applications/web",
      "packages/components",
      "packages/domain",
      "packages/storage",
    ],
  },
});
