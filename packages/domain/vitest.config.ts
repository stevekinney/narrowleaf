import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineProject } from "vitest/config";

export default defineProject({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "../storage/wrangler.test.jsonc" },
    }),
  ],
  test: {
    name: "domain",
    include: ["source/**/*.test.ts"],
  },
});
