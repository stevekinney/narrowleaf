import { defineConfig } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import configuration from "../playwright.config.ts";

const root = resolve(import.meta.dirname, "..");
const revision = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).trim();
const desktop = configuration.projects?.find(({ name }) => name === "desktop");
const server = Array.isArray(configuration.webServer)
  ? configuration.webServer[0]
  : undefined;
if (!desktop || !server) throw new Error("The desktop test server is missing.");

export default defineConfig({
  ...configuration,
  testDir: resolve(root, "tests"),
  testMatch: "**/mark-done-retry.spec.ts",
  grep: /a 500 keeps the page/,
  globalSetup: resolve(root, "tests/support/global-setup.ts"),
  globalTeardown: resolve(root, "tests/support/global-teardown.ts"),
  webServer: { ...server, cwd: root },
  workers: 1,
  retries: 0,
  reporter: "line",
  outputDir: resolve(root, "tmp/recordings/NL-17/test-output"),
  projects: [
    {
      ...desktop,
      metadata: { markDoneReviewRevision: revision },
      use: {
        ...desktop.use,
        video: { mode: "on", size: { width: 1280, height: 800 } },
      },
    },
  ],
});
