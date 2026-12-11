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
  // Packages the components import. Without this, the dev server finds them on
  // the first request, re-optimizes and reloads the page mid-test.
  optimizeDeps: {
    include: [
      "@narrowleaf/components > @base-ui/react/alert-dialog",
      "@narrowleaf/components > @base-ui/react/button",
      "@narrowleaf/components > @base-ui/react/input",
      "@narrowleaf/components > @base-ui/react/menu",
      "@narrowleaf/components > class-variance-authority",
      "@narrowleaf/components > clsx",
      "@narrowleaf/components > tailwind-merge",
      "lucide-react/icons/circle-alert",
      "lucide-react/icons/arrow-left",
      "lucide-react/icons/arrow-right",
      "lucide-react/icons/chevron-down",
      "lucide-react/icons/code",
      "lucide-react/icons/key",
      "lucide-react/icons/key-round",
      "lucide-react/icons/check",
      "lucide-react/icons/circle-check",
      "@narrowleaf/components > lucide-react/icons/circle-alert",
      "@simplewebauthn/browser",
      "lucide-react/icons/inbox",
      "lucide-react/icons/log-out",
      "lucide-react/icons/user",
    ],
  },
  server: { port: ports.dev, strictPort: true },
});
