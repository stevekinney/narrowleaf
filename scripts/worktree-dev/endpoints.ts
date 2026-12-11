// Where Playwright's three servers live: branch-named HTTPS addresses behind Portless, or loopback
// ports when Portless is off or the run is in CI
// (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
import {
  checkoutIdentity,
  portlessNameFor,
  type CheckoutIdentity,
  type ServerRole,
} from "./checkout.ts";
import {
  portlessBinary,
  runCommand,
  urlForName,
  type Runner,
} from "./portless.ts";

export type Endpoint = {
  /** What the browser and the tests use as the base URL. */
  origin: string;
  /** The loopback port the server listens on. */
  port: number;
  /** The Portless name to register, or null when the server runs without Portless. */
  portlessName: string | null;
};

export type Endpoints = {
  mode: "named" | "loopback";
  /** Why loopback was chosen, when it was not asked for. */
  note: string | null;
  endToEnd: Endpoint;
  preview: Endpoint;
  previewUnguarded: Endpoint;
};

const roleByEndpoint = {
  endToEnd: "e2e",
  preview: "preview",
  previewUnguarded: "preview-unguarded",
} as const satisfies Record<string, ServerRole>;

type Environment = Record<string, string | undefined>;

/** CI and `PORTLESS=0` keep the loopback ports, as before. */
export function wantsNamedAddresses(environment: Environment): boolean {
  const inCi = (environment.CI ?? "") !== "";
  return !inCi && environment.PORTLESS !== "0";
}

function loopbackEndpoints(
  identity: CheckoutIdentity,
  note: string | null,
): Endpoints {
  const loopback = (port: number): Endpoint => ({
    origin: `http://localhost:${String(port)}`,
    port,
    portlessName: null,
  });
  return {
    mode: "loopback",
    note,
    endToEnd: loopback(identity.ports.endToEnd),
    preview: loopback(identity.ports.preview),
    previewUnguarded: loopback(identity.ports.previewUnguarded),
  };
}

type Lookup = (name: string) => string | null;

export function resolveEndpoints(options: {
  identity: CheckoutIdentity;
  environment: Environment;
  urlFor: Lookup;
}): Endpoints {
  const { identity, environment, urlFor } = options;
  if (!wantsNamedAddresses(environment)) {
    return loopbackEndpoints(identity, null);
  }
  const named = (key: keyof typeof roleByEndpoint, port: number) => {
    const portlessName = portlessNameFor(identity.slug, roleByEndpoint[key]);
    const origin = urlFor(portlessName);
    return origin === null ? null : { origin, port, portlessName };
  };
  const endToEnd = named("endToEnd", identity.ports.endToEnd);
  const preview = named("preview", identity.ports.preview);
  const previewUnguarded = named(
    "previewUnguarded",
    identity.ports.previewUnguarded,
  );
  if (endToEnd === null || preview === null || previewUnguarded === null) {
    return loopbackEndpoints(
      identity,
      "Portless couldn't name the servers, so this run uses loopback ports.",
    );
  }
  return { mode: "named", note: null, endToEnd, preview, previewUnguarded };
}

const cacheVariable = "NARROWLEAF_ENDPOINTS";

/**
 * The endpoints for this run. The first process to ask works them out and passes them to its children
 * through the environment, so Playwright's workers don't each ask Portless again.
 */
export function loadEndpoints(
  environment: Environment = process.env,
  run: Runner = runCommand,
): Endpoints {
  const cached = environment[cacheVariable];
  if (cached !== undefined && cached !== "") {
    return JSON.parse(cached) as Endpoints;
  }
  const endpoints = resolveEndpoints({
    identity: checkoutIdentity(),
    environment,
    urlFor: (name) => urlForName(name, run),
  });
  environment[cacheVariable] = JSON.stringify(endpoints);
  return endpoints;
}

/** The shell command that serves an endpoint: the plain command, or Portless in front of it. */
export function serve(endpoint: Endpoint, command: string): string {
  if (endpoint.portlessName === null) return command;
  const portless = `"${portlessBinary()}" ${endpoint.portlessName} --app-port ${String(endpoint.port)}`;
  return `${portless} ${command}`;
}
