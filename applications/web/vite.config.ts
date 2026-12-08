import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { derivePorts } from "../../scripts/ports.ts";

const ports = derivePorts();
const stateDirectory = process.env.NARROWLEAF_STATE_DIRECTORY;

export default defineConfig({
  plugins: [
    cloudflare({
      viteEnvironment: { name: "ssr" },
      persistState: stateDirectory ? { path: stateDirectory } : true,
      inspectorPort:
        process.env.CLOUDFLARE_ENV === "end-to-end" ? false : ports.inspector,
    }),
    tailwindcss(),
    reactRouter(),
  ],
  server: { port: ports.dev, strictPort: true },
});
