import { defineConfig, devices } from "@playwright/test";
import { derivePorts } from "./scripts/ports.ts";
import { endToEndStateDirectory } from "./tests/support/end-to-end-state.ts";
import { guardedOrigin } from "./tests/support/production-build.ts";

const ports = derivePorts();
const port = ports.endToEnd;
const baseURL = `http://localhost:${String(port)}`;
const stateDirectory = endToEndStateDirectory();
const writeVariables = (variant: "guarded" | "unguarded") =>
  `node tests/support/write-production-build-variables.ts ${variant}`;

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL },
  projects: [
    {
      name: "desktop",
      testIgnore: "**/*.production-build.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "phone",
      testIgnore: "**/*.production-build.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "production-build",
      testMatch: "**/*.production-build.spec.ts",
      use: { baseURL: guardedOrigin },
    },
  ],
  globalSetup: "./tests/support/global-setup.ts",
  globalTeardown: "./tests/support/global-teardown.ts",
  webServer: [
    {
      command: `pnpm --filter @narrowleaf/web exec vite dev --port ${String(port)} --strictPort`,
      // `/` redirects to a 404 page until sign-in exists; the root route's data URL answers 202.
      url: `${baseURL}/_.data`,
      env: {
        CLOUDFLARE_ENV: "end-to-end",
        NARROWLEAF_STATE_DIRECTORY: endToEndStateDirectory(),
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `pnpm run build && ${writeVariables("guarded")} && CLOUDFLARE_ENV=end-to-end NARROWLEAF_STATE_DIRECTORY="${stateDirectory}/preview-guarded" pnpm --filter @narrowleaf/web exec vite preview --port ${String(ports.preview)} --strictPort --bypass-lock`,
      port: ports.preview,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: `${writeVariables("unguarded")} && CLOUDFLARE_ENV=end-to-end NARROWLEAF_STATE_DIRECTORY="${stateDirectory}/preview-unguarded" pnpm --filter @narrowleaf/web exec vite preview --port ${String(ports.previewUnguarded)} --strictPort --bypass-lock`,
      port: ports.previewUnguarded,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
