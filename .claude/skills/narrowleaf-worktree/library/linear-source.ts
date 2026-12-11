// The Linear evidence source. The real one asks the engine's read-only Linear MCP server; tests answer
// `mcp.call` beneath the mod. Nothing here writes to Linear: only get_issue is ever called.
import type { EngineInterface } from "claude-code";

import type { Blocker, IssueEvidence } from "../types";
import { describeSearch, findLinearServer } from "./linear-server";
import { messageOf } from "./local-commands";
import { parseIssue, withBlockerIssue } from "./linear-evidence";

export type LinearFetchResult =
  | { kind: "ok"; evidence: IssueEvidence }
  | { kind: "not-found" }
  | { kind: "not-connected"; reason: string }
  | { kind: "error"; reason: string };

export type LinearSource = {
  fetchIssue(identifier: string): Promise<LinearFetchResult>;
};

type Engine = EngineInterface;

type RawResult = { json: unknown } | { failure: LinearFetchResult };

function textOf(content: readonly unknown[]): string {
  return content
    .map((block) => {
      const record = block as { type?: unknown; text?: unknown };
      return record.type === "text" && typeof record.text === "string"
        ? record.text
        : "";
    })
    .join("\n");
}

type IssueRequest = {
  server: string;
  identifier: string;
  includeRelations: boolean;
};

async function getIssue($: Engine, request: IssueRequest): Promise<RawResult> {
  const { server, identifier, includeRelations } = request;
  let result;
  try {
    result = await $.mcp.call(server, "get_issue", {
      id: identifier,
      includeRelations,
    });
  } catch (error) {
    return {
      failure: {
        kind: "not-connected",
        reason: `Could not reach the "${server}" server: ${messageOf(error)}`,
      },
    };
  }
  const body = textOf(result.content);
  if (result.isError) {
    const isMissing = /not found|no issue|does not exist/i.test(body);
    return {
      failure: isMissing
        ? { kind: "not-found" }
        : {
            kind: "error",
            reason: body.slice(0, 300) || "Linear reported an error.",
          },
    };
  }
  try {
    return { json: JSON.parse(body) as unknown };
  } catch {
    return {
      failure: { kind: "error", reason: "Linear's answer was not JSON." },
    };
  }
}

/** Each lookup is one Linear call, so only this many blockers get their status read. */
const maximumBlockerLookups = 8;

async function completeBlockers(
  $: Engine,
  server: string,
  blockers: readonly Blocker[],
): Promise<Blocker[]> {
  const completed: Blocker[] = [];
  for (const [index, blocker] of blockers.entries()) {
    if (index >= maximumBlockerLookups) {
      completed.push(blocker);
      continue;
    }
    const raw = await getIssue($, {
      server,
      identifier: blocker.identifier,
      includeRelations: false,
    });
    completed.push(
      "json" in raw ? withBlockerIssue(blocker, raw.json) : blocker,
    );
  }
  return completed;
}

/**
 * The configured server first. When the engine has no such server, look for the one connected
 * server that has Linear's tools and use it, so a connector under another name still works.
 */
async function firstIssue(
  $: Engine,
  configured: string,
  identifier: string,
): Promise<{ server: string; raw: RawResult }> {
  const request = { identifier, includeRelations: true };
  const raw = await getIssue($, { server: configured, ...request });
  if (!("failure" in raw) || raw.failure.kind !== "not-connected") {
    return { server: configured, raw };
  }
  const search = await findLinearServer($);
  if (search.kind !== "found" || search.server === configured) {
    return {
      server: configured,
      raw: {
        failure: {
          kind: "not-connected",
          reason: `${raw.failure.reason}${describeSearch(search)}`,
        },
      },
    };
  }
  return {
    server: search.server,
    raw: await getIssue($, { server: search.server, ...request }),
  };
}

export function createMcpLinearSource($: Engine, server: string): LinearSource {
  return {
    async fetchIssue(identifier) {
      const first = await firstIssue($, server, identifier);
      const raw = first.raw;
      if ("failure" in raw) return raw.failure;
      const evidence = parseIssue(raw.json);
      if (typeof evidence === "string")
        return { kind: "error", reason: evidence };
      if (evidence.identifier.toUpperCase() !== identifier.toUpperCase()) {
        return { kind: "not-found" };
      }
      const blockers = await completeBlockers(
        $,
        first.server,
        evidence.blockers,
      );
      return { kind: "ok", evidence: { ...evidence, blockers } };
    },
  };
}
