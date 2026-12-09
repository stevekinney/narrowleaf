import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineProject } from "vitest/config";

export default defineProject({
  plugins: [
    tailwindcss(),
    reactRouter(),
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // The plugin loads applications/web/.dev.vars, which the README has people create. Setting
      // the variable empty here makes tests give the same result with or without that file.
      miniflare: { bindings: { NARROWLEAF_DEV_USER: "" } },
    }),
  ],
  test: {
    name: "web",
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", "build/**", ".wrangler/**"],
  },
});
