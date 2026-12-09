import { expect, test } from "vitest";
import { isMcpScope, mcpScopeLabels, supportedScopesIn } from "./mcp-scopes.ts";

test("only the two workshop permissions are scopes", () => {
  expect(isMcpScope("mcp:read")).toBe(true);
  expect(isMcpScope("mcp:capture")).toBe(true);
  expect(isMcpScope("mcp:write")).toBe(false);
  expect(isMcpScope(undefined)).toBe(false);
});

test("supported scopes keep the page order and drop the rest", () => {
  expect(supportedScopesIn(["mcp:capture", "other", "mcp:read"])).toEqual([
    "mcp:read",
    "mcp:capture",
  ]);
  expect(supportedScopesIn(["other"])).toEqual([]);
});

test("each scope has the approved copy", () => {
  expect(mcpScopeLabels["mcp:read"]).toBe("Read your Inbox");
  expect(mcpScopeLabels["mcp:capture"]).toBe("Add items to your Inbox");
});
