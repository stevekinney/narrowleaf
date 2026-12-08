import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { reactRouter } from "@react-router/dev/vite";
import { defineProject } from "vitest/config";

export default defineProject({
  plugins: [
    reactRouter(),
    cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } }),
  ],
  test: {
    name: "web",
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", "build/**", ".wrangler/**"],
  },
});
