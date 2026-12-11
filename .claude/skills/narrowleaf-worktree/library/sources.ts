// The three outside readers, built over the engine's `$`, and the context a pane hands to its handlers.
import type { EngineInterface, PluginOptions } from "claude-code";

import type { CloudflareSource } from "./cloudflare-evidence";
import { createWranglerSource } from "./cloudflare-source";
import { createGhSource, type GitHubSource } from "./github-source";
import { createMcpLinearSource, type LinearSource } from "./linear-source";

type Engine = EngineInterface;

export type Sources = {
  linear: LinearSource;
  cloudflare: CloudflareSource;
  github: (root: string) => GitHubSource;
};

export type Context = { sources: Sources; options: PluginOptions };

const defaultLinearServer = "claude.ai Linear";

export function createSources($: Engine, options: PluginOptions): Sources {
  const configured = options["linearServer"];
  const server =
    typeof configured === "string" && configured !== ""
      ? configured
      : defaultLinearServer;
  return {
    linear: createMcpLinearSource($, server),
    cloudflare: createWranglerSource($),
    github: (root) => createGhSource($, root),
  };
}
