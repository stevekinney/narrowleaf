// What the Cloudflare tab knows, and what it refuses to claim. Read-only by construction: the only
// verb here is `read`. Smoke evidence counts only when it names the serving version in the same
// environment; anything else is historical, and no evidence at all is "unknown".
import type {
  CloudflareSnapshot,
  CloudflareView,
  ServingVersion,
  SmokeRecord,
} from "../types";
import { describeAge } from "./freshness";

export type CloudflareConfiguration = {
  account: string;
  worker: string;
  environment: "preview" | "production";
};

export type CloudflareReading =
  | { kind: "ok"; snapshot: CloudflareSnapshot }
  | { kind: "unwired"; reason: string }
  | { kind: "unauthenticated"; reason: string }
  | { kind: "throttled"; reason: string }
  | { kind: "error"; reason: string };

export type CloudflareSource = {
  read(configuration: CloudflareConfiguration): Promise<CloudflareReading>;
};

export type CloudflareOptions = {
  cloudflareAccount?: unknown;
  cloudflareWorker?: unknown;
  cloudflareEnvironment?: unknown;
};

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The account, Worker and environment the person selected, or what is still missing. */
export function readConfiguration(
  options: CloudflareOptions,
): { configuration: CloudflareConfiguration } | { missing: string[] } {
  const account = trimmed(options.cloudflareAccount);
  const worker = trimmed(options.cloudflareWorker);
  const environment = trimmed(options.cloudflareEnvironment).toLowerCase();
  const missing: string[] = [];
  if (account === "") missing.push("account");
  if (worker === "") missing.push("Worker");
  if (environment !== "preview" && environment !== "production") {
    missing.push("environment (preview or production)");
  }
  if (
    missing.length > 0 ||
    (environment !== "preview" && environment !== "production")
  ) {
    return { missing };
  }
  return { configuration: { account, worker, environment } };
}

/**
 * No reader is wired in this build: the machine has a Cloudflare API key but no API token, and the
 * Cloudflare MCP server needs authorising. This source says so instead of guessing.
 */
export const unwiredCloudflareSource: CloudflareSource = {
  read: () =>
    Promise.resolve({
      kind: "unwired",
      reason:
        "No read-only Cloudflare reader is wired in this build. Serving versions and smoke evidence stay unknown.",
    }),
};

export type VersionEvidence = {
  version: ServingVersion;
  smoke: "pass" | "fail" | "unknown";
  record: SmokeRecord | null;
};

export type CloudflareEvidence = {
  versions: VersionEvidence[];
  /** Smoke results for another environment or for a version that no longer serves. */
  historical: SmokeRecord[];
};

function sameEnvironment(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function latest(records: readonly SmokeRecord[]): SmokeRecord | null {
  const sorted = [...records].sort((a, b) => a.at.localeCompare(b.at));
  return sorted.at(-1) ?? null;
}

/** Matches smoke to each serving version by environment and version id, never by time. */
export function matchEvidence(
  snapshot: CloudflareSnapshot,
): CloudflareEvidence {
  const used = new Set<SmokeRecord>();
  const versions = snapshot.serving.map((version) => {
    const matches = snapshot.smoke.filter(
      (record) =>
        sameEnvironment(record.environment, snapshot.environment) &&
        record.versionId === version.versionId,
    );
    const record = latest(matches);
    for (const match of matches) used.add(match);
    return {
      version,
      record,
      smoke: record === null ? ("unknown" as const) : record.result,
    };
  });
  return {
    versions,
    historical: snapshot.smoke.filter((record) => !used.has(record)),
  };
}

/** The view after a reading. A failed reading keeps the last good snapshot and its date. */
export function applyReading(
  previous: CloudflareView,
  reading: CloudflareReading,
  now: number,
): CloudflareView {
  const base = { ...previous, isLoading: false, missing: [] };
  if (reading.kind === "ok") {
    return {
      ...base,
      status: "ok",
      snapshot: reading.snapshot,
      observedAt: now,
      message: null,
    };
  }
  return { ...base, status: reading.kind, message: reading.reason };
}

export function notConfiguredView(
  previous: CloudflareView,
  missing: string[],
): CloudflareView {
  return {
    ...previous,
    status: "not-configured",
    missing,
    isLoading: false,
    message: null,
  };
}

export function failedSmoke(
  snapshot: CloudflareSnapshot | null,
): VersionEvidence[] {
  if (snapshot === null) return [];
  return matchEvidence(snapshot).versions.filter(
    (entry) => entry.smoke === "fail",
  );
}

export type CloudflareLines = {
  status: string;
  freshness: string | null;
  isStale: boolean;
  rows: string[];
  historical: string[];
};

const statusText: Record<CloudflareView["status"], string> = {
  "not-configured": "Not configured",
  unwired: "No reader wired",
  unauthenticated: "Not signed in to Cloudflare",
  ok: "Read",
  throttled: "Throttled; showing the last snapshot",
  error: "Could not read; showing the last snapshot",
};

// Selecting a target is not enough yet: say so, instead of sending the person to /config for nothing.
const unwiredHint =
  "No read-only Cloudflare reader is wired yet (NL-86), so selecting a target will not show versions.";

/** The words the Cloudflare tab draws. Unmatched evidence reads "unknown", never "pass". */
export function describeCloudflare(
  view: CloudflareView,
  now: number,
): CloudflareLines {
  const lines: CloudflareLines = {
    status: statusText[view.status],
    freshness: null,
    isStale: false,
    rows: [],
    historical: [],
  };
  if (view.status === "not-configured") {
    lines.rows.push(
      `Select the ${view.missing.join(", ") || "Cloudflare target"} in /config.`,
    );
    lines.rows.push(unwiredHint);
  }
  if (view.message !== null) lines.rows.push(view.message);
  if (view.snapshot === null) return lines;
  const age = describeAge(view.observedAt, now);
  lines.freshness = `Snapshot of ${view.snapshot.worker} (${view.snapshot.environment}) ${age.text}`;
  lines.isStale = age.isStale;
  const evidence = matchEvidence(view.snapshot);
  for (const entry of evidence.versions) {
    const revision =
      entry.version.revision === null
        ? ""
        : ` @ ${entry.version.revision.slice(0, 7)}`;
    lines.rows.push(
      `${String(entry.version.percentage)}% ${entry.version.versionId}${revision}: smoke ${entry.smoke}`,
    );
  }
  const lastDeployment = view.snapshot.deployments.at(0);
  if (lastDeployment !== undefined) {
    lines.rows.push(
      `Latest deployment ${lastDeployment.id}: ${lastDeployment.result} (${lastDeployment.createdAt})`,
    );
  }
  lines.historical = evidence.historical.map(
    (record) =>
      `${record.environment} ${record.versionId}: ${record.result} at ${record.at} (historical)`,
  );
  return lines;
}

export function cloudflareObservationKey(view: CloudflareView): string {
  const { snapshot } = view;
  if (snapshot === null) return "none";
  const serving = snapshot.serving
    .map((version) => `${version.versionId}:${String(version.percentage)}`)
    .join(",");
  return `${snapshot.environment}|${serving}|${String(view.observedAt ?? "")}`;
}

/** Preview evidence for a pull request exists only when a version was built from its head commit. */
export function previewForRevision(
  view: CloudflareView,
  headSha: string,
): { versionId: string; smoke: "pass" | "fail" | "unknown" } | null {
  const { snapshot } = view;
  if (snapshot === null || snapshot.environment !== "preview") return null;
  const found = matchEvidence(snapshot).versions.find(
    (entry) => entry.version.revision === headSha,
  );
  return found === undefined
    ? null
    : { versionId: found.version.versionId, smoke: found.smoke };
}
