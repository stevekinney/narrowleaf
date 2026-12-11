import { expect, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import type { On } from "claude-code";

import { specCandidates } from "../hooks/behaviour/next-prompt";
import { root, scriptHost } from "./support";

type Row = {
  role: "user" | "assistant";
  text: string;
  toolUses: {
    tool_use_id: string;
    tool: string;
    input: Record<string, unknown>;
  }[];
};

const prompt: Row = { role: "user", text: "fix it", toolUses: [] };
const edit = (path: string): Row => ({
  role: "assistant",
  text: "",
  toolUses: [{ tool_use_id: path, tool: "Edit", input: { file_path: path } }],
});

/** Returns what the box was finally offered. */
function setup(on: On, rows: Row[], existing: string[] = []) {
  const seen: string[] = [];
  on("prompt.suggest", (_, event) => {
    seen.push(event.text);
    return { isShown: true };
  });
  scriptHost(on, () => undefined);
  on("session.messages", () => ({ value: rows }));
  on("fs.exists", (_, event) => ({ value: existing.includes(event.path) }));
  return seen;
}

const suggest = ($: Engine) =>
  $.prompt.suggest({ text: "Looks good", origin: { kind: "suggestion" } });

test("a route edit suggests the Playwright spec it guesses, when it exists", async ($, on) => {
  const seen = setup(
    on,
    [prompt, edit(`${root}/applications/web/application/routes/done.tsx`)],
    [`${root}/tests/done.spec.ts`],
  );
  await suggest($);
  expect(seen).toEqual(["Run the done Playwright spec"]);
});

test("a package edit suggests that package's Vitest suite", async ($, on) => {
  const seen = setup(on, [
    prompt,
    edit(`${root}/packages/storage/library/owner-store.ts`),
  ]);
  await suggest($);
  expect(seen).toEqual(["Run the storage Vitest suite"]);
});

test("a plugin edit suggests the plugin tests; a spec edit suggests that spec", async ($, on) => {
  const seen = setup(on, [
    prompt,
    edit(`${root}/tests/inbox.spec.ts`),
    edit(`${root}/.claude/skills/narrowleaf-worktree/library/state.ts`),
  ]);
  await suggest($);
  expect(seen).toEqual(["Run the plugin tests"]);
});

test("a route with no spec, a turn with no edit and an earlier turn's edit leave the engine's text", async ($, on) => {
  const seen = setup(on, [
    edit(`${root}/packages/domain/a.ts`),
    prompt,
    { role: "assistant", text: "done", toolUses: [] },
  ]);
  await suggest($);
  expect(seen).toEqual(["Looks good"]);
});

test("spec names are guessed from dotted route files", () => {
  expect(specCandidates("profile.passkeys.tsx")).toEqual([
    "profile.passkeys",
    "profile-passkeys",
    "profile",
  ]);
});
