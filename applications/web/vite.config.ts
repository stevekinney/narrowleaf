import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";
import { derivePorts } from "../../scripts/ports.ts";

const ports = derivePorts();

export default defineConfig({
  plugins: [
    cloudflare({
      viteEnvironment: { name: "ssr" },
      inspectorPort: ports.inspector,
    }),
    reactRouter(),
  ],
  server: { port: ports.dev, strictPort: true },
});
