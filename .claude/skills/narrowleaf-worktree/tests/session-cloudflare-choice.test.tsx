import { expect, test } from "claude-code/testing";

import {
  describeEnvironment,
  environmentKey,
} from "../hooks/session/cloudflare-choice";

const input = {
  key: environmentKey,
  label: "Cloudflare environment",
  isHidden: false,
  provider: { plugin: "narrowleaf-worktree", tier: "user" },
} as never;

test("the row says which Worker the choice reads", () => {
  expect(describeEnvironment(input, {}).description).toContain("narrowleaf.");
  expect(
    describeEnvironment(input, { cloudflareEnvironment: "preview" })
      .description,
  ).toContain("narrowleaf-preview");
  expect(
    describeEnvironment(input, {
      cloudflareEnvironment: "preview",
      cloudflareWorker: "mine",
    }).description,
  ).toContain("mine");
});

test("a hidden row stays hidden", () => {
  expect(
    describeEnvironment({ ...(input as object), isHidden: true } as never, {})
      .isHidden,
  ).toBe(true);
});

// Needs registerCloudflareChoice wired in register.tsx. The picker itself is the manifest's
// `options` list, which `config.describe` cannot give (see the report).
test("the engine's describe call reaches the mod's hook", async ($) => {
  const described = await $.config.describe(input);
  expect(described.label).toBe("Cloudflare environment");
  expect(described.description).toContain("narrowleaf");
});
