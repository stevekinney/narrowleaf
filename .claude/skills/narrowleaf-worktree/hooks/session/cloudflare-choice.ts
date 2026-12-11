// The /config row for `cloudflareEnvironment`. The picker itself (production or preview) is the
// manifest's `options` list: `config.describe` can only change a row's label, help text and whether
// it is hidden, never its kind. This hook says which Worker each choice reads.
import type {
  ConfigDescribeInput,
  ConfigDescribeResult,
  PluginOptions,
  Register,
} from "claude-code";

import { readConfiguration } from "../../library/cloudflare-evidence";

export const environmentKey = "narrowleaf-worktree.cloudflareEnvironment";

export function describeEnvironment(
  input: ConfigDescribeInput,
  options: PluginOptions,
): ConfigDescribeResult {
  const read = readConfiguration(options);
  const worker =
    "configuration" in read ? read.configuration.worker : "an unknown Worker";
  return {
    label: "Cloudflare environment",
    description: `Production or preview. The Cloudflare tab now reads ${worker}.`,
    isHidden: input.isHidden,
  };
}

export function registerCloudflareChoice(
  on: Parameters<Register>[0],
  options: PluginOptions,
): void {
  on("config.describe", { key: environmentKey }, (_, event) =>
    describeEnvironment(event, options),
  );
}
