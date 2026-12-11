// The Cloudflare reader: the checkout's own wrangler, which is already signed in on this machine.
// Read-only by construction: only `deployments list` and `versions list` are ever run.
import type { EngineInterface } from "claude-code";

import type {
  CloudflareSnapshot,
  DeploymentRecord,
  ServingVersion,
} from "../types";
import { currentCheckout } from "./checkout";
import type {
  CloudflareConfiguration,
  CloudflareReading,
  CloudflareSource,
} from "./cloudflare-evidence";
import { messageOf } from "./local-commands";

type Engine = EngineInterface;

const wranglerPath = "applications/web/node_modules/.bin/wrangler";
const timeoutMilliseconds = 45_000;

type RawDeployment = {
  id?: unknown;
  created_on?: unknown;
  versions?: { version_id?: unknown; percentage?: unknown }[];
};
type RawVersion = { id?: unknown; metadata?: { created_on?: unknown } };

type Run = { json: unknown } | { failure: CloudflareReading };

function classify(text: string): CloudflareReading {
  const reason =
    text.trim().slice(0, 300) || "wrangler failed without saying why.";
  if (/not logged in|authenticat|unauthori[sz]ed|\b10000\b/i.test(text)) {
    return { kind: "unauthenticated", reason };
  }
  if (/\b429\b|rate limit|too many requests/i.test(text)) {
    return { kind: "throttled", reason };
  }
  return { kind: "error", reason };
}

async function wrangler(
  $: Engine,
  root: string,
  parameters: readonly string[],
  account: string,
): Promise<Run> {
  try {
    const result = await $.process.run(
      [`${root}/${wranglerPath}`, ...parameters, "--json"],
      {
        cwd: `${root}/applications/web`,
        timeoutMs: timeoutMilliseconds,
        ...(account === "" ? {} : { env: { CLOUDFLARE_ACCOUNT_ID: account } }),
      },
    );
    if (result.exitCode !== 0) {
      return { failure: classify(`${result.stderr}\n${result.stdout}`) };
    }
    return { json: JSON.parse(result.stdout) as unknown };
  } catch (error) {
    return { failure: classify(messageOf(error)) };
  }
}

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** The newest deployment is what serves now; each of its versions with its share of traffic. */
function serving(
  deployments: readonly RawDeployment[],
  versions: readonly RawVersion[],
): ServingVersion[] {
  const created = new Map(
    versions.map((version) => [
      text(version.id) ?? "",
      text(version.metadata?.created_on),
    ]),
  );
  const newest = [...deployments]
    .sort((a, b) =>
      (text(a.created_on) ?? "").localeCompare(text(b.created_on) ?? ""),
    )
    .at(-1);
  return (newest?.versions ?? []).flatMap((entry) => {
    const versionId = text(entry.version_id);
    if (versionId === null) return [];
    const percentage =
      typeof entry.percentage === "number" ? entry.percentage : 0;
    return [
      {
        versionId,
        percentage,
        createdAt: created.get(versionId) ?? null,
        // Versions are uploaded without a commit message or tag, so the revision is unknown.
        revision: null,
      },
    ];
  });
}

function deploymentRecords(
  deployments: readonly RawDeployment[],
): DeploymentRecord[] {
  return deployments
    .flatMap((deployment) => {
      const id = text(deployment.id);
      const createdAt = text(deployment.created_on);
      // A deployment wrangler lists is one Cloudflare applied.
      return id === null || createdAt === null
        ? []
        : [{ id, createdAt, result: "success" as const }];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);
}

async function read(
  $: Engine,
  configuration: CloudflareConfiguration,
): Promise<CloudflareReading> {
  const checkout = await currentCheckout($);
  if (checkout === null) {
    return { kind: "error", reason: "This session is not in a git checkout." };
  }
  const name = ["--name", configuration.worker];
  const deployments = await wrangler(
    $,
    checkout.root,
    ["deployments", "list", ...name],
    configuration.account,
  );
  if ("failure" in deployments) return deployments.failure;
  const versions = await wrangler(
    $,
    checkout.root,
    ["versions", "list", ...name],
    configuration.account,
  );
  if ("failure" in versions) return versions.failure;
  if (!Array.isArray(deployments.json) || !Array.isArray(versions.json)) {
    return { kind: "error", reason: "wrangler's answer was not a list." };
  }
  const rawDeployments = deployments.json as RawDeployment[];
  const snapshot: CloudflareSnapshot = {
    environment: configuration.environment,
    worker: configuration.worker,
    serving: serving(rawDeployments, versions.json as RawVersion[]),
    deployments: deploymentRecords(rawDeployments),
    smoke: [],
  };
  return { kind: "ok", snapshot };
}

export function createWranglerSource($: Engine): CloudflareSource {
  return { read: (configuration) => read($, configuration) };
}
