import { describe, expect, test } from "claude-code/testing";

import {
  explanationNote,
  localExplanation,
  maximumPromptCharacters,
  redact,
} from "../library/explanations";
import type { ExplanationRecord, LocalObservation } from "../types";
import { PANE, scriptHost, statusCommand, statusJson } from "./support";

describe("redaction and bounds", () => {
  test("credentials are removed", () => {
    const dirty = [
      "Authorization: Bearer abcdefghijklmnop1234",
      "ghp_abcdefghijklmnopqrstuvwxyz0123456789",
      "lin_api_abcdefghijklmnopqrstuvwx",
      "CLOUDFLARE_API_TOKEN=cfut_abcdefghijklmnopqrstuvwxyz",
      "SESSION_SECRET=0123456789abcdef0123456789abcdef",
      "CF_API_KEY=deadbeefdeadbeefdeadbeef",
      "DATABASE_PASSWORD=correct-horse-battery",
      "password: hunter2",
      "sk-abcdefghijklmnopqrstuvwxyz",
    ].join("\n");
    const clean = redact(dirty);
    for (const secret of [
      "abcdefghijklmnop1234",
      "ghp_",
      "lin_api_",
      "cfut_",
      "hunter2",
      "sk-abc",
      "0123456789abcdef0123456789abcdef",
      "deadbeefdeadbeefdeadbeef",
      "correct-horse-battery",
    ]) {
      expect(clean).not.toContain(secret);
    }
    expect(clean).toContain("[redacted]");
  });

  test("the prompt is bounded and carries only the evidence it was given", () => {
    const observation: LocalObservation = {
      isFromCli: true,
      receivedAt: 0,
      status: {
        checkoutPath: "/w",
        state: "failed",
        observedAt: "t",
        taskId: 4,
        reason: "boom",
      },
    };
    const built = localExplanation(observation, {
      action: "logs",
      isOk: true,
      at: 0,
      output: `API_TOKEN=abc123\n${"x".repeat(10_000)}`,
    });
    expect(built.prompt.length).toBeLessThanOrEqual(maximumPromptCharacters);
    expect(built.prompt).not.toContain("abc123");
    expect(built.prompt).toContain("API_TOKEN=[redacted]");
    expect(built.prompt).toContain("State: Failed");
    expect(built.prompt).toContain("Reason: boom");
    expect(built.prompt).toContain("Do not run commands");
  });
});

describe("older explanations", () => {
  const record: ExplanationRecord = {
    subject: "local",
    observationKey: "a",
    askedAt: 0,
    promptCharacters: 10,
    error: null,
  };
  test("one for an older observation says so", () => {
    expect(explanationNote(record, "b")).toMatch(/older observation/);
    expect(explanationNote(record, "a")).toMatch(/about this observation/);
    expect(explanationNote(undefined, "a")).toBeNull();
    expect(explanationNote({ ...record, error: "busy" }, "a")).toMatch(
      /failed: busy.*unchanged/,
    );
  });
});

function failedHost(on: Parameters<typeof scriptHost>[0]) {
  let reads = 0;
  return scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === statusCommand) {
      // The CLI stamps every reading with the time it was taken.
      reads += 1;
      const observedAt = new Date(
        Date.UTC(2026, 11, 9, 12, 0, reads),
      ).toISOString();
      return {
        stdout: statusJson({
          state: "failed",
          taskId: 4,
          reason: "The task ended: Failed.",
          observedAt,
        }),
      };
    }
    if (line === "node scripts/worktree-dev.ts logs")
      return { stdout: "boom: TOKEN=supersecretvalue\n" };
    return undefined;
  });
}

test("redraw and refresh perform zero model calls", async ($, on) => {
  failedHost(on);
  const submitted: string[] = [];
  on("prompt.submit", (_, event) => {
    submitted.push(event.text);
    return { text: event.text };
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "tab:linear" });
  await ui.press({ key: "tab:cloudflare" });
  await ui.press({ key: "tab:local" });
  await ui.unmount();

  expect(submitted).toEqual([]);
});

test("Explain sends one prompt built from the evidence on screen, and nothing else changes", async ($, on) => {
  failedHost(on);
  const submitted: string[] = [];
  on("prompt.submit", (_, event) => {
    submitted.push(event.text);
    return { text: event.text };
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "local:logs" });
  const before = await ui.find({ type: "Text", text: /^● Failed$/ });
  expect(before).toBeDefined();
  await ui.press({ key: "local:explain" });

  expect(submitted).toHaveLength(1);
  const prompt = submitted[0] ?? "";
  expect(prompt).toContain("Reason: The task ended: Failed.");
  expect(prompt).toContain("boom:");
  expect(prompt).not.toContain("supersecretvalue");
  expect(prompt).not.toContain("Linear");
  expect(
    await ui.find({ type: "Text", text: /about this observation/ }),
  ).toBeDefined();
  // The provider-derived state is exactly what it was.
  expect((await ui.find({ type: "Text", text: /^● Failed$/ }))?.text).toBe(
    before?.text,
  );
  await ui.unmount();
});

test("a new observation makes an earlier explanation distinguishable", async ($, on) => {
  const { clock } = failedHost(on);
  on("prompt.submit", (_, event) => ({ text: event.text }));
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "local:explain" });
  expect(
    await ui.find({ type: "Text", text: /about this observation/ }),
  ).toBeDefined();

  await clock.advance(60_000);
  await ui.press({ key: "refresh" });

  expect(
    await ui.find({
      type: "Text",
      text: /about an older observation; ask again/,
    }),
  ).toBeDefined();
  await ui.unmount();
});

test("a model failure leaves the observed state intact and is recorded on the explanation", async ($, on) => {
  const { clock } = failedHost(on);
  on("prompt.submit", () => ({ drop: "the model is busy" }));
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "local:explain" });
  await clock.settle();

  expect(
    await ui.find({
      type: "Text",
      text: /failed: The prompt was not accepted: the model is busy/,
    }),
  ).toBeDefined();
  expect(await ui.find({ type: "Text", text: /^● Failed$/ })).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /^The task ended: Failed\.$/ }),
  ).toBeDefined();
  await ui.unmount();
});

test("Explain is offered only where there is a failure to explain", async ($, on) => {
  scriptHost(on, (argv) =>
    argv.join(" ") === statusCommand
      ? {
          stdout: statusJson({
            state: "ready",
            taskId: 4,
            httpsUrl: "https://x.narrowleaf.localhost",
          }),
        }
      : undefined,
  );
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  expect(
    await ui.find({ type: "Button", key: "local:explain" }),
  ).toBeUndefined();
  await ui.unmount();
});
