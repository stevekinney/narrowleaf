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
<<<<<<< HEAD
      // The plugin loads applications/web/.dev.vars, which the README has people create. Setting
      // the variable empty here makes tests give the same result with or without that file.
      miniflare: { bindings: { NARROWLEAF_DEV_USER: "" } },
||||||| parent of 64a0e3a (Create an account with a passkey and an invite code (NL-14))
    cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } }),
=======
      // A known invite code for tests that go through the Worker, whether or not `.dev.vars` exists.
      miniflare: { bindings: { NARROWLEAF_INVITE_CODE: "narrowleaf-vitest" } },
>>>>>>> 64a0e3a (Create an account with a passkey and an invite code (NL-14))
    }),
  ],
  test: {
    name: "web",
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", "build/**", ".wrangler/**"],
  },
});
