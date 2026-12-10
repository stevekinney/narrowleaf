// Finds the Linear MCP server when the configured name isn't connected. The default name,
// "claude.ai Linear", is what `claude mcp list` prints, but a session can connect the same
// connector under another name (the Desktop app uses a UUID), so the engine says "no connected
// MCP tool". The connected tools carry the real name: `mcp__<server>__<tool>`.
import type { EngineInterface } from "claude-code";

type Engine = EngineInterface;

/** Tools that together say "this is Linear": `get_issue` alone would match other trackers. */
const requiredTool = "get_issue";
const linearTools = ["list_issues", "list_issue_statuses"] as const;

export type ServerSearch =
  | { kind: "found"; server: string }
  | { kind: "none"; withGetIssue: string[] }
  | { kind: "several"; candidates: string[] };

function serversByTool(names: readonly string[]): Map<string, Set<string>> {
  const servers = new Map<string, Set<string>>();
  for (const name of names) {
    if (!name.startsWith("mcp__")) continue;
    const rest = name.slice("mcp__".length);
    const split = rest.indexOf("__");
    if (split <= 0) continue;
    const server = rest.slice(0, split);
    const tools = servers.get(server) ?? new Set<string>();
    tools.add(rest.slice(split + 2));
    servers.set(server, tools);
  }
  return servers;
}

async function connectedToolNames($: Engine): Promise<string[]> {
  try {
    const tools = await $.tool.list();
    return tools.filter((tool) => tool.mcp).map((tool) => tool.name);
  } catch {
    return [];
  }
}

/** The one connected server that has Linear's tools, or what was seen when there isn't one. */
export async function findLinearServer($: Engine): Promise<ServerSearch> {
  const servers = serversByTool(await connectedToolNames($));
  const withGetIssue = [...servers]
    .filter(([, tools]) => tools.has(requiredTool))
    .map(([server]) => server);
  const candidates = [...servers]
    .filter(
      ([, tools]) =>
        tools.has(requiredTool) && linearTools.some((tool) => tools.has(tool)),
    )
    .map(([server]) => server);
  const [only] = candidates;
  if (candidates.length === 1 && only !== undefined) {
    return { kind: "found", server: only };
  }
  return candidates.length > 1
    ? { kind: "several", candidates }
    : { kind: "none", withGetIssue };
}

/** What to add to "could not reach" so the person can act on it. */
export function describeSearch(search: ServerSearch): string {
  if (search.kind === "found") return "";
  if (search.kind === "several") {
    return ` Several connected servers look like Linear (${search.candidates.join(", ")}); set linearServer to the one to use.`;
  }
  return search.withGetIssue.length === 0
    ? " No connected server has a get_issue tool; connect the Linear server."
    : ` Connected servers with get_issue: ${search.withGetIssue.join(", ")}; none also has Linear's list tools. Set linearServer to the right one.`;
}
