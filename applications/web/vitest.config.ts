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
    deps: {
      // Every test file's first request loads the whole route tree in its own Worker. Base UI's menu
      // and React Router are hundreds of small modules, and loading them one by one took 1.3 s
      // alone and past the 5 s test timeout when the files load in parallel. Bundling them once
      // brings the first request back to about 0.7 s. Add a dependency here when a new one makes
      // the first request slow again.
      optimizer: {
        ssr: {
          enabled: true,
          include: [
            "@narrowleaf/components > @base-ui/react/menu",
            "@simplewebauthn/server",
            "react-router",
          ],
        },
      },
    },
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", "build/**", ".wrangler/**"],
  },
});
