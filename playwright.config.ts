import { defineConfig, devices } from "@playwright/test";
import { derivePorts } from "./scripts/ports.ts";
import { endToEndStateDirectory } from "./tests/support/end-to-end-state.ts";

const port = derivePorts().endToEnd;
const baseURL = `http://localhost:${String(port)}`;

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
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "phone",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  globalSetup: "./tests/support/global-setup.ts",
  globalTeardown: "./tests/support/global-teardown.ts",
  webServer: {
    command: `pnpm --filter @narrowleaf/web exec vite dev --port ${String(port)} --strictPort`,
    url: `${baseURL}/`,
    env: {
      CLOUDFLARE_ENV: "end-to-end",
      NARROWLEAF_STATE_DIRECTORY: endToEndStateDirectory(),
    },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
