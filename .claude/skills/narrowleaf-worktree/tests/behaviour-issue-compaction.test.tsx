import { expect, test } from "claude-code/testing";
import type { SessionMessage } from "claude-code";

import {
  branchSelectionKey,
  issueNote,
} from "../hooks/behaviour/issue-through-compaction";
import { emptyLinear } from "../library/state";
import type { LinearView } from "../types";
import { issue84, mcpAnswer } from "./linear-fixtures";
import { scriptHost } from "./support";

const turn: SessionMessage = { role: "user", text: "hello", toolUses: [] };

const view: LinearView = {
  ...emptyLinear,
  selection: { identifier: "NL-84", origin: "selected" },
  isVerified: true,
  evidence: {
    identifier: "NL-84",
    title: "Local tab",
    url: "https://linear.app/x",
    status: "In Progress",
    gitBranchName: null,
    updatedAt: "2026-12-09T00:00:00.000Z",
    blockers: [],
    grooming: { state: "missing", text: "", groomedOn: null, isStale: false },
    criteria: [
      { text: "Shows the state", isChecked: true },
      { text: "Starts the server", isChecked: false },
    ],
  },
};

test("the note carries identifier, title, status and criteria", () => {
  const note = issueNote(view) ?? "";
  expect(note).toContain("NL-84: Local tab");
  expect(note).toContain("Status: In Progress");
  expect(note).toContain("- [x] Shows the state");
  expect(note).toContain("- [ ] Starts the server");
  expect(issueNote({ ...emptyLinear })).toBeNull();
});

test("a compaction keeps the selected issue as the last message, once, and remembers it per branch", async ($, on) => {
  // Registered before the mock store, so it is nearer the caller and sees the write first.
  const sets: unknown[] = [];
  on("store.set", { key: /branch-selection/ }, (_, event, next) => {
    sets.push([event.key, event.value]);
    return next(event);
  });
  scriptHost(on, () => undefined, { branch: "feature-x" });
  on("mcp.call", () => mcpAnswer(issue84));
  const seen: (string | undefined)[] = [];
  on("session.compact", (_, event) => {
    seen.push(event.instructions);
    return { messages: [{ role: "user", text: "summary", toolUses: [] }] };
  });
  await $.command.run({ command: "narrowleaf", args: "issue nl-84" });

  const first = await $.session.compact({
    trigger: "manual",
    messages: [turn],
  });
  const second = await $.session.compact({
    trigger: "manual",
    messages: first.messages ?? [],
  });
  expect(first.messages?.at(-1)?.text).toContain("NL-84");
  expect(seen[0]).toContain("Keep this issue");
  expect(second.messages?.filter((m) => m.text.includes("NL-84")).length).toBe(
    1,
  );
  expect(sets).toContainEqual([branchSelectionKey("feature-x"), "NL-84"]);
});

test("with no selection the compaction is left alone", async ($, on) => {
  scriptHost(on, () => undefined);
  on("state.get", () => ({ value: undefined, version: 0 }));
  on("session.compact", () => ({
    messages: [{ role: "user", text: "summary", toolUses: [] }],
  }));
  const done = await $.session.compact({ trigger: "auto", messages: [turn] });
  expect(done.messages).toHaveLength(1);
});
