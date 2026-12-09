// Names a checkout: its branch slug, its address and its Pueue label
// (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { derivePorts, portsForPath } from "../ports.ts";

type Ports = ReturnType<typeof portsForPath>;

/** Every checkout's address ends in this, under `.localhost`. */
export const applicationName = "narrowleaf";
export const hostnameSuffix = `${applicationName}.localhost`;

const maximumLabelLength = 63;
const hashLength = 6;
const taskLabelHashLength = 8;

/** The extra server a name belongs to. The development server has no role prefix. */
export type ServerRole = "e2e" | "preview" | "preview-unguarded";

export type CheckoutIdentity = {
  path: string;
  /** The checked-out branch, or null on a detached HEAD. */
  branch: string | null;
  slug: string;
  ports: Ports;
  /** Pueue's label for this checkout's task, derived from its path, not its branch. */
  taskLabel: string;
};

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * The branch as one DNS label: lowercase, each run of characters outside `a-z` and `0-9` becomes a
 * single `-`, and the ends are trimmed. A slug that had to drop anything besides `/` and `-`, that is
 * empty, or that is longer than a label allows, ends in `-` and a short hash of the branch name.
 */
export function branchSlug(branch: string): string {
  const lowered = branch.toLowerCase();
  const slug = lowered.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const hash = sha256(branch).slice(0, hashLength);
  if (slug === "") return `checkout-${hash}`;
  const lossy = /[^a-z0-9/-]/.test(lowered);
  if (!lossy && slug.length <= maximumLabelLength) return slug;
  const suffix = `-${hash}`;
  const kept = slug
    .slice(0, maximumLabelLength - suffix.length)
    .replace(/-+$/, "");
  return `${kept}${suffix}`;
}

export function hostnameFor(slug: string, role?: ServerRole): string {
  const prefix = role === undefined ? "" : `${role}.`;
  return `${prefix}${slug}.${hostnameSuffix}`;
}

/** The name Portless is given. It appends `.localhost` itself. */
export function portlessNameFor(slug: string, role?: ServerRole): string {
  return hostnameFor(slug, role).replace(/\.localhost$/, "");
}

export function taskLabelFor(canonicalPath: string): string {
  return `${applicationName}-${sha256(canonicalPath).slice(0, taskLabelHashLength)}`;
}

/** The checked-out branch, or null when HEAD is detached or Git can't say. */
export function readBranch(checkoutPath: string): string | null {
  const result = spawnSync("git", ["symbolic-ref", "--short", "-q", "HEAD"], {
    cwd: checkoutPath,
    encoding: "utf8",
  });
  const branch = result.stdout.trim();
  return result.status === 0 && branch !== "" ? branch : null;
}

type IdentityOptions = {
  /** Any path inside the checkout. Defaults to this script's checkout. */
  path?: string;
  branch?: string | null;
};

export function checkoutIdentity(
  options: IdentityOptions = {},
): CheckoutIdentity {
  const root =
    options.path ?? resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  // `.native` returns the on-disk case, so a path typed in another case gives the same identity.
  const canonical = realpathSync.native(root);
  const branch =
    options.branch === undefined ? readBranch(canonical) : options.branch;
  const slug = branchSlug(branch ?? basename(canonical));
  const ports =
    options.path === undefined ? derivePorts() : portsForPath(canonical);
  return {
    path: canonical,
    branch,
    slug,
    ports,
    taskLabel: taskLabelFor(canonical),
  };
}
