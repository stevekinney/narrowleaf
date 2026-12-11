// The two permissions an MCP client can hold, each independent of the other
// (documentation/decisions/0034-scope-and-revoke-mcp-client-grants.md).
export const mcpScopes = ["mcp:read", "mcp:capture"] as const;

export type McpScope = (typeof mcpScopes)[number];

export const mcpScopeLabels: Record<McpScope, string> = {
  "mcp:read": "Read your Inbox",
  "mcp:capture": "Add items to your Inbox",
};

export function isMcpScope(value: unknown): value is McpScope {
  return (
    typeof value === "string" && mcpScopes.some((scope) => scope === value)
  );
}

/** The supported scopes among `requested`, in the order the page shows them, without repeats. */
export function supportedScopesIn(requested: readonly string[]): McpScope[] {
  return mcpScopes.filter((scope) => requested.includes(scope));
}
