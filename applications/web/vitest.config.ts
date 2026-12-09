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
      // the variables here makes tests give the same result with or without that file: no
      // development user, and a known invite code for tests that go through the Worker.
      miniflare: {
        bindings: {
          NARROWLEAF_DEV_USER: "",
          NARROWLEAF_INVITE_CODE: "narrowleaf-vitest",
        },
      },
    }),
  ],
  test: {
    name: "web",
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", "build/**", ".wrangler/**"],
  },
});
