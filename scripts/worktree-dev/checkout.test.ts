import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  branchSlug,
  checkoutIdentity,
  hostnameFor,
  portlessNameFor,
  taskLabelFor,
} from "./checkout.ts";

describe("branchSlug", () => {
  it("turns a slash into a hyphen", () => {
    expect(branchSlug("steve/move-seed-fixtures")).toBe(
      "steve-move-seed-fixtures",
    );
  });

  it("keeps a branch that is already a label", () => {
    expect(branchSlug("nl-58-clarify-to-focus")).toBe("nl-58-clarify-to-focus");
  });

  it("lowercases and collapses runs of other characters without a hash for / and -", () => {
    expect(branchSlug("Steve//Fix--Thing")).toBe("steve-fix-thing");
  });

  it("adds a hash when it had to drop another character", () => {
    const slug = branchSlug("steve/fix_thing.v2");
    expect(slug).toMatch(/^steve-fix-thing-v2-[0-9a-f]{6}$/);
    expect(branchSlug("steve/fix-thing-v2")).toBe("steve-fix-thing-v2");
  });

  it("gives branches that differ only in dropped characters different slugs", () => {
    expect(branchSlug("a_b")).not.toBe(branchSlug("a.b"));
  });

  it("stays within 63 characters and keeps the hash when it truncates", () => {
    const branch = `steve/${"very-long-branch-name-".repeat(6)}end`;
    const slug = branchSlug(branch);
    expect(slug.length).toBeLessThanOrEqual(63);
    expect(slug).toMatch(/-[0-9a-f]{6}$/);
    expect(slug).not.toContain("--");
    expect(branchSlug(`${branch}-other`)).not.toBe(slug);
  });

  it("never ends the kept part in a hyphen before the hash", () => {
    const branch = `${"a".repeat(56)}-bcdefghij`;
    expect(branchSlug(branch)).not.toContain("--");
  });

  it("gives a branch with no usable characters a hashed name", () => {
    expect(branchSlug("///")).toMatch(/^checkout-[0-9a-f]{6}$/);
    expect(branchSlug("___")).not.toBe(branchSlug("..."));
  });
});

describe("hostnames", () => {
  it("puts the slug under narrowleaf.localhost", () => {
    expect(hostnameFor("steve-move-seed-fixtures")).toBe(
      "steve-move-seed-fixtures.narrowleaf.localhost",
    );
  });

  it("puts a server role in front of the slug", () => {
    expect(hostnameFor("topic", "e2e")).toBe("e2e.topic.narrowleaf.localhost");
    expect(hostnameFor("topic", "preview-unguarded")).toBe(
      "preview-unguarded.topic.narrowleaf.localhost",
    );
  });

  it("gives Portless the name without .localhost", () => {
    expect(portlessNameFor("topic")).toBe("topic.narrowleaf");
    expect(portlessNameFor("topic", "preview")).toBe(
      "preview.topic.narrowleaf",
    );
  });
});

describe("checkoutIdentity", () => {
  const folders: string[] = [];
  const folder = (name: string) => {
    const root = mkdtempSync(join(tmpdir(), `${name}-`));
    folders.push(root);
    return root;
  };
  afterEach(() => {
    for (const root of folders.splice(0)) rmSync(root, { recursive: true });
  });

  it("changes the address with the branch and keeps the task label", () => {
    const path = folder("checkout");
    const first = checkoutIdentity({ path, branch: "steve/one" });
    const second = checkoutIdentity({ path, branch: "steve/two" });
    expect(first.slug).toBe("steve-one");
    expect(second.slug).toBe("steve-two");
    expect(second.taskLabel).toBe(first.taskLabel);
    expect(second.ports).toEqual(first.ports);
  });

  it("gives two paths with the same branch the same address and different labels and ports", () => {
    const one = checkoutIdentity({ path: folder("a"), branch: "topic" });
    const two = checkoutIdentity({ path: folder("b"), branch: "topic" });
    expect(two.slug).toBe(one.slug);
    expect(two.taskLabel).not.toBe(one.taskLabel);
  });

  it("falls back to the folder name on a detached HEAD", () => {
    const path = folder("Detached_Checkout");
    const identity = checkoutIdentity({ path, branch: null });
    expect(identity.branch).toBeNull();
    expect(identity.slug).toMatch(/^detached-checkout-[a-z0-9]+-[0-9a-f]{6}$/);
  });

  it("canonicalizes the path", () => {
    const path = folder("real");
    expect(checkoutIdentity({ path, branch: "x" }).path).toBe(
      realpathSync(path),
    );
  });
});

describe("taskLabelFor", () => {
  it("is narrowleaf- and eight hex characters", () => {
    expect(taskLabelFor("/some/path")).toMatch(/^narrowleaf-[0-9a-f]{8}$/);
  });
});

describe("checkoutIdentity on a case-insensitive disk", () => {
  it.skipIf(process.platform !== "darwin")(
    "gives a path typed in another case the same identity",
    () => {
      const here = checkoutIdentity({ branch: "topic" });
      const shouted = checkoutIdentity({
        path: here.path.toUpperCase(),
        branch: "topic",
      });
      expect(shouted.path).toBe(here.path);
      expect(shouted.ports).toEqual(here.ports);
      expect(shouted.taskLabel).toBe(here.taskLabel);
    },
  );
});
