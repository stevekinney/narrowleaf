import { defineConfig, devices } from "@playwright/test";
import { loadEndpoints, serve } from "./scripts/worktree-dev/endpoints.ts";
import { endToEndStateDirectory } from "./tests/support/end-to-end-state.ts";

// Branch-named HTTPS addresses behind Portless, or loopback ports in CI and with PORTLESS=0
// (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
const endpoints = loadEndpoints();
if (endpoints.note !== null) console.warn(endpoints.note);
const named = endpoints.mode === "named";
const baseURL = endpoints.endToEnd.origin;
// Portless registers a loopback upstream, so the servers bind it explicitly.
const bindFlag = named ? " --host 127.0.0.1" : "";
// Portless's certificate authority isn't in the browser's trust store until `portless trust` runs.
// Portless cleans up its child processes only when it is asked to stop. Playwright's default is to
// kill the wrapper outright, which strands the dev server and keeps the run from ending.
const gracefulShutdown = named
  ? { signal: "SIGTERM" as const, timeout: 10_000 }
  : undefined;
const trustOptions = named
  ? {
      ignoreHTTPSErrors: true,
      launchOptions: { args: ["--ignore-certificate-errors"] },
    }
  : {};
const stateDirectory = endToEndStateDirectory();
const writeVariables = (variant: "guarded" | "unguarded") =>
  `node tests/support/write-production-build-variables.ts ${variant}`;

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL, ...trustOptions },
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
      use: { baseURL: endpoints.preview.origin },
    },
  ],
  globalSetup: "./tests/support/global-setup.ts",
  globalTeardown: "./tests/support/global-teardown.ts",
  webServer: [
    {
      command: serve(
        endpoints.endToEnd,
        `pnpm --filter @narrowleaf/web exec vite dev --port ${String(endpoints.endToEnd.port)} --strictPort${bindFlag}`,
      ),
      // `/` redirects to a 404 page until sign-in exists; the root route's data URL answers 202.
      url: `${baseURL}/_.data`,
      ignoreHTTPSErrors: named,
      env: {
        CLOUDFLARE_ENV: "end-to-end",
        NARROWLEAF_STATE_DIRECTORY: endToEndStateDirectory(),
      },
      reuseExistingServer: false,
      ...(gracefulShutdown === undefined ? {} : { gracefulShutdown }),
      timeout: 120_000,
    },
    {
      command: `pnpm run build && ${writeVariables("guarded")} && CLOUDFLARE_ENV=end-to-end NARROWLEAF_STATE_DIRECTORY="${stateDirectory}/preview-guarded" ${serve(endpoints.preview, `pnpm --filter @narrowleaf/web exec vite preview --port ${String(endpoints.preview.port)} --strictPort --bypass-lock${bindFlag}`)}`,
      // A port check, not a URL check: the guarded build answers 503 everywhere, on purpose.
      port: endpoints.preview.port,
      reuseExistingServer: false,
      ...(gracefulShutdown === undefined ? {} : { gracefulShutdown }),
      timeout: 180_000,
    },
    {
      command: `${writeVariables("unguarded")} && CLOUDFLARE_ENV=end-to-end NARROWLEAF_STATE_DIRECTORY="${stateDirectory}/preview-unguarded" ${serve(endpoints.previewUnguarded, `pnpm --filter @narrowleaf/web exec vite preview --port ${String(endpoints.previewUnguarded.port)} --strictPort --bypass-lock${bindFlag}`)}`,
      port: endpoints.previewUnguarded.port,
      reuseExistingServer: false,
      ...(gracefulShutdown === undefined ? {} : { gracefulShutdown }),
      timeout: 180_000,
    },
  ],
});
