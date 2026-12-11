import { describe, expect, test } from "vitest";
import { resourceFor } from "./mcp-configuration.ts";

function environmentWith(resource: string): Env {
  // Only `MCP_RESOURCE_URL` is read.
  return { MCP_RESOURCE_URL: resource } as unknown as Env;
}

function resourceAt(url: string, configured = ""): string | null {
  return resourceFor(new Request(url), environmentWith(configured));
}

describe("where MCP is served", () => {
  test.each([
    ["http://localhost:5544/inbox", "http://localhost:5544/mcp"],
    ["http://127.0.0.1:5544/inbox", "http://127.0.0.1:5544/mcp"],
    [
      "http://main.narrowleaf.localhost/inbox",
      "http://main.narrowleaf.localhost/mcp",
    ],
    [
      "https://main.narrowleaf.localhost/inbox",
      "https://main.narrowleaf.localhost/mcp",
    ],
  ])("with no configured resource, %s is this machine", (url, expected) => {
    expect(resourceAt(url)).toBe(expected);
  });

  test.each([
    "https://narrowleaf.lostgradient.workers.dev/inbox",
    "https://narrowleaf-preview.lostgradient.workers.dev/inbox",
    "https://evil-localhost.example.com/inbox",
    "https://localhost.example.com/inbox",
    "https://localhost:5544/inbox",
  ])("with no configured resource, %s is off", (url) => {
    expect(resourceAt(url)).toBeNull();
  });

  test("a configured resource is served only on its own origin", () => {
    const configured = "https://narrowleaf.lostgradient.workers.dev/mcp";
    expect(
      resourceAt("https://narrowleaf.lostgradient.workers.dev/", configured),
    ).toBe(configured);
    expect(
      resourceAt(
        "https://narrowleaf-preview.lostgradient.workers.dev/",
        configured,
      ),
    ).toBeNull();
    expect(resourceAt("http://localhost:5544/", configured)).toBeNull();
  });
});
