import { describe, expect, it } from "vitest";
import { checkoutIdentity } from "./checkout.ts";
import {
  loadEndpoints,
  resolveEndpoints,
  serve,
  wantsNamedAddresses,
} from "./endpoints.ts";
import type { Runner } from "./portless.ts";

const identity = checkoutIdentity({ branch: "steve/topic" });
const urlFor = (name: string) => `https://${name}.localhost:18443`;

describe("wantsNamedAddresses", () => {
  it.each([
    [{}, true],
    [{ CI: "" }, true],
    [{ CI: "true" }, false],
    [{ PORTLESS: "0" }, false],
    [{ PORTLESS: "1" }, true],
  ])("for %j is %s", (environment, expected) => {
    expect(wantsNamedAddresses(environment)).toBe(expected);
  });
});

describe("resolveEndpoints", () => {
  it("names each server from the branch slug and keeps the checkout's ports", () => {
    const endpoints = resolveEndpoints({ identity, environment: {}, urlFor });
    expect(endpoints.mode).toBe("named");
    expect(endpoints.endToEnd).toEqual({
      origin: "https://e2e.steve-topic.narrowleaf.localhost:18443",
      port: identity.ports.endToEnd,
      portlessName: "e2e.steve-topic.narrowleaf",
    });
    expect(endpoints.preview.portlessName).toBe(
      "preview.steve-topic.narrowleaf",
    );
    expect(endpoints.previewUnguarded.portlessName).toBe(
      "preview-unguarded.steve-topic.narrowleaf",
    );
    expect(endpoints.preview.port).toBe(identity.ports.preview);
  });

  it("uses loopback ports in CI", () => {
    const endpoints = resolveEndpoints({
      identity,
      environment: { CI: "true" },
      urlFor,
    });
    expect(endpoints).toMatchObject({ mode: "loopback", note: null });
    expect(endpoints.endToEnd.origin).toBe(
      `http://localhost:${String(identity.ports.endToEnd)}`,
    );
    expect(endpoints.endToEnd.portlessName).toBeNull();
  });

  it("uses loopback ports with PORTLESS=0", () => {
    const endpoints = resolveEndpoints({
      identity,
      environment: { PORTLESS: "0" },
      urlFor,
    });
    expect(endpoints.mode).toBe("loopback");
  });

  it("falls back, and says why, when Portless can't name one server", () => {
    const endpoints = resolveEndpoints({
      identity,
      environment: {},
      urlFor: (name) => (name.startsWith("preview.") ? null : urlFor(name)),
    });
    expect(endpoints.mode).toBe("loopback");
    expect(endpoints.note).toContain("Portless couldn't name");
  });
});

describe("serve", () => {
  it("returns the plain command for a loopback server", () => {
    const endpoints = resolveEndpoints({
      identity,
      environment: { CI: "1" },
      urlFor,
    });
    expect(serve(endpoints.endToEnd, "vite dev")).toBe("vite dev");
  });

  it("puts Portless in front with the name and the fixed port", () => {
    const { endToEnd } = resolveEndpoints({
      identity,
      environment: {},
      urlFor,
    });
    const command = serve(endToEnd, "vite dev --strictPort");
    expect(command).toContain("node_modules/.bin/portless");
    expect(command).toContain(
      `e2e.steve-topic.narrowleaf --app-port ${String(identity.ports.endToEnd)} vite dev --strictPort`,
    );
  });
});

describe("loadEndpoints", () => {
  const asking: Runner = (_command, commandArguments) => ({
    status: 0,
    stdout: JSON.stringify({
      url: `https://${commandArguments[1] ?? ""}.localhost`,
    }),
  });

  it("works the endpoints out once and passes them on through the environment", () => {
    const environment: Record<string, string | undefined> = {};
    const first = loadEndpoints(environment, asking);
    const failing: Runner = () => ({ status: 1, stdout: "" });
    expect(loadEndpoints(environment, failing)).toEqual(first);
  });
});
