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
          // MCP is on in tests, served at https://example.com/mcp. Requests to other origins
          // (http://example.com, which most route tests use) reach React Router alone.
          MCP_RESOURCE_URL: "https://example.com/mcp",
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
            "@cloudflare/workers-oauth-provider",
            "@narrowleaf/components > @base-ui/react/alert-dialog",
            "@narrowleaf/components > @base-ui/react/menu",
            "@simplewebauthn/server",
            "react-router",
            "zod",
          ],
        },
      },
    },
    // The first request in each file loads the whole Worker, which now includes the OAuth provider.
    // With a hundred files starting at once that can pass the 5 s default on a busy machine.
    testTimeout: 20_000,
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", "build/**", ".wrangler/**"],
  },
});
