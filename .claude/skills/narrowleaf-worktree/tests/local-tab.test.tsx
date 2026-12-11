import { expect, test } from "claude-code/testing";

import {
  PANE,
  root,
  scriptHost,
  statusCommand,
  statusJson,
  type Reply,
} from "./support";

const https = "https://nl-84-local-tab.narrowleaf.localhost";

type Shown = {
  fields: Record<string, unknown>;
  buttons: string[];
  absent: string[];
  heading: RegExp;
};

// For each state: the Buttons drawn, and the actions explained as unavailable instead.
const shown: Shown[] = [
  {
    fields: { state: "stopped" },
    heading: /^○ Stopped$/,
    buttons: ["local:start"],
    absent: ["Stop", "Logs"],
  },
  {
    fields: { state: "queued", taskId: 4 },
    heading: /^◐ Queued$/,
    buttons: ["local:stop", "local:logs"],
    absent: ["Start"],
  },
  {
    fields: { state: "paused", taskId: 4, reason: "Paused in Pueue." },
    heading: /^◐ Paused$/,
    buttons: ["local:stop", "local:logs"],
    absent: ["Start"],
  },
  {
    fields: { state: "starting", taskId: 4 },
    heading: /^◐ Starting$/,
    buttons: ["local:stop", "local:logs"],
    absent: ["Start"],
  },
  {
    fields: {
      state: "ready",
      taskId: 4,
      httpsUrl: https,
      loopbackUrl: "http://localhost:5173",
    },
    heading: /^● Ready$/,
    buttons: ["local:stop", "local:logs"],
    absent: ["Start"],
  },
  {
    fields: {
      state: "failed",
      taskId: 4,
      taskEnded: true,
      reason: "The task ended: exit 1.",
    },
    heading: /^● Failed$/,
    buttons: ["local:start", "local:stop", "local:logs"],
    absent: [],
  },
  {
    fields: {
      state: "failed",
      taskId: 4,
      reason: "No route appeared inside the startup window.",
    },
    heading: /^● Failed$/,
    buttons: ["local:stop", "local:logs"],
    absent: ["Start"],
  },
  {
    fields: { state: "unavailable", reason: "Pueue isn't answering." },
    heading: /^● Unavailable$/,
    buttons: [],
    absent: ["Start", "Stop", "Logs"],
  },
  {
    fields: { state: "external", httpsUrl: https },
    heading: /^● Running outside Pueue$/,
    buttons: [],
    absent: ["Start", "Stop", "Logs"],
  },
];

for (const surface of ["terminal", "desktop"] as const) {
  for (const row of shown) {
    test(`${row.fields["state"] as string} on ${surface}: what is drawn and which actions exist`, async ($, on) => {
      const { calls } = scriptHost(on, (argv) =>
        argv.join(" ") === statusCommand
          ? { stdout: statusJson(row.fields) }
          : undefined,
      );
      const ui = await $.ui.mount({ ...PANE, surface });
      await ui.press({ key: "refresh" });

      expect(await ui.find({ type: "Text", text: row.heading })).toBeDefined();
      if (typeof row.fields["reason"] === "string") {
        expect(
          await ui.find({ type: "Text", text: row.fields["reason"] }),
        ).toBeDefined();
      }
      for (const key of ["local:start", "local:stop", "local:logs"]) {
        const isDrawn = (await ui.find({ type: "Button", key })) !== undefined;
        expect(isDrawn).toBe(row.buttons.includes(key));
      }
      // An action that cannot run is not drawn at all, as a button or as an "unavailable" line.
      for (const name of row.absent) {
        expect(
          await ui.find({ type: "Text", text: `${name} unavailable` }),
        ).toBeUndefined();
        expect(await ui.find({ type: "Button", text: name })).toBeUndefined();
      }
      // The bare HTTPS address is a link only for a verified route, and there is no Open app link.
      expect(
        await ui.find({ type: "Link", text: /^Open app/ }),
      ).toBeUndefined();
      const hasLink =
        (await ui.find({ type: "Link", text: https })) !== undefined;
      expect(hasLink).toBe(typeof row.fields["httpsUrl"] === "string");
      if (typeof row.fields["loopbackUrl"] === "string") {
        expect(await ui.find({ type: "Text", text: "loopback" })).toBeDefined();
        expect(
          await ui.find({ type: "Link", text: row.fields["loopbackUrl"] }),
        ).toBeDefined();
      }
      // Drawing and refreshing only ever read the status; nothing was started or stopped.
      expect(
        calls
          .map((call) => call.argv[2])
          .filter((word) => word === "start" || word === "stop"),
      ).toEqual([]);
      await ui.unmount();
    });
  }
}

test("the HTTPS link points at the verified address", async ($, on) => {
  scriptHost(on, (argv) =>
    argv.join(" ") === statusCommand
      ? { stdout: statusJson({ state: "ready", taskId: 4, httpsUrl: https }) }
      : undefined,
  );
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  const link = await ui.find({ type: "Link", text: https });
  expect(link?.text).toContain(https);
  await ui.unmount();
});

test("Start runs start without --wait, in the session checkout, and nothing else", async ($, on) => {
  let state: Record<string, unknown> = { state: "stopped" };
  const { calls } = scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === statusCommand) return { stdout: statusJson(state) };
    if (line === "node scripts/worktree-dev.ts start") {
      state = { state: "starting", taskId: 9 };
      return { stdout: "Started task 9.\n" };
    }
    return undefined;
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "local:start" });

  const start = calls.filter((call) => call.argv[2] === "start");
  expect(start).toHaveLength(1);
  expect(start[0]?.argv).toEqual(["node", "scripts/worktree-dev.ts", "start"]);
  expect(start[0]?.cwd).toBe(root);
  // The pane reads again afterwards and shows what the CLI now says, not what it hoped.
  expect(await ui.find({ type: "Text", text: /Starting/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /Started task 9/ })).toBeDefined();
  expect(await ui.find({ type: "Button", key: "local:start" })).toBeUndefined();
  expect(calls.some((call) => call.argv[2] === "stop")).toBe(false);
  await ui.unmount();
});

test("Stop runs stop alone, with a timeout above the CLI’s own waits", async ($, on) => {
  const { calls } = scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === statusCommand) {
      return {
        stdout: statusJson({ state: "ready", taskId: 4, httpsUrl: https }),
      };
    }
    if (line === "node scripts/worktree-dev.ts stop")
      return { stdout: "Stopped task 4.\n" };
    return undefined;
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "local:stop" });

  const stops = calls.filter((call) => call.argv[2] === "stop");
  expect(stops.map((call) => call.argv.join(" "))).toEqual([
    "node scripts/worktree-dev.ts stop",
  ]);
  expect(stops[0]?.cwd).toBe(root);
  // The CLI waits up to 5 s for the task and 10 s for the route before it sweeps the port.
  expect(stops[0]?.timeoutMs ?? 0).toBeGreaterThan(15_000);
  expect(calls.some((call) => call.argv[2] === "start")).toBe(false);
  expect(await ui.find({ type: "Text", text: /Stopped task 4/ })).toBeDefined();
  await ui.unmount();
});

test("Logs reads the task log and shows it", async ($, on) => {
  const { calls } = scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === statusCommand)
      return {
        stdout: statusJson({
          state: "failed",
          taskId: 4,
          reason: "The task ended: Failed.",
        }),
      };
    if (line === "node scripts/worktree-dev.ts logs")
      return { stdout: "vite: port 5173 is busy\n" };
    return undefined;
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "local:logs" });

  expect(calls.filter((call) => call.argv[2] === "logs")[0]?.argv).toEqual([
    "node",
    "scripts/worktree-dev.ts",
    "logs",
  ]);
  expect(
    await ui.find({ type: "Text", text: /port 5173 is busy/ }),
  ).toBeDefined();
  await ui.unmount();
});

test("a secret is redacted before long log output is cut, so no tail can keep its value", async ($, on) => {
  const secret = "0123456789abcdef0123456789abcdef";
  scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === statusCommand)
      return { stdout: statusJson({ state: "failed", taskId: 4 }) };
    if (line === "node scripts/worktree-dev.ts logs")
      return { stdout: `SESSION_SECRET=${secret}\n${"x".repeat(3963)}\nend` };
    return undefined;
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "local:logs" });

  expect(await ui.find({ type: "Text", text: /xxxxxxxx/ })).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: new RegExp(secret) }),
  ).toBeUndefined();
  await ui.unmount();
});

test("a stale pane never asks the CLI for what it would refuse", async ($, on) => {
  let state: Record<string, unknown> = { state: "stopped" };
  const { calls } = scriptHost(on, (argv) => {
    if (argv.join(" ") === statusCommand) return { stdout: statusJson(state) };
    return undefined;
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  expect(await ui.find({ type: "Button", key: "local:start" })).toBeDefined();
  // Someone else started the server after the pane last looked.
  state = { state: "ready", taskId: 7, httpsUrl: https };
  await ui.press({ key: "local:start" });

  expect(calls.some((call) => call.argv[2] === "start")).toBe(false);
  expect(
    await ui.find({
      type: "Text",
      text: /Not run: The server is already running/,
    }),
  ).toBeDefined();
  expect(await ui.find({ type: "Text", text: /Ready/ })).toBeDefined();
  await ui.unmount();
});

test("a failed action keeps the observed state and shows what the CLI said", async ($, on) => {
  scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === statusCommand)
      return { stdout: statusJson({ state: "stopped" }) };
    if (line === "node scripts/worktree-dev.ts start")
      return { exitCode: 1, stderr: "Pueue wouldn't add the task.\n" };
    return undefined;
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "local:start" });

  expect(
    await ui.find({ type: "Text", text: /did not succeed/ }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /Pueue wouldn't add the task/ }),
  ).toBeDefined();
  expect(await ui.find({ type: "Text", text: /Stopped/ })).toBeDefined();
  await ui.unmount();
});

const unusable: [string, Reply][] = [
  ["text", { stdout: "Pueue exploded" }],
  ["an empty answer", { stdout: "" }],
  ["an unknown state", { stdout: statusJson({ state: "booting" }) }],
  ["a command that cannot run", { error: "spawn node ENOENT" }],
];
for (const [name, reply] of unusable) {
  test(`${name} shows Unavailable with a reason and no actions`, async ($, on) => {
    scriptHost(on, (argv) =>
      argv.join(" ") === statusCommand ? reply : undefined,
    );
    const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
    await ui.press({ key: "refresh" });

    expect(await ui.find({ type: "Text", text: /Unavailable/ })).toBeDefined();
    expect(
      await ui.find({ type: "Text", text: /^● Unavailable$/ }),
    ).toBeDefined();
    // The reason is drawn on its own line, and the pane says the mod, not the CLI, read it.
    expect(
      await ui.find({ type: "Text", text: /^The status command/ }),
    ).toBeDefined();
    expect(
      await ui.find({ type: "Text", text: /Read by the plugin, not the CLI/ }),
    ).toBeDefined();
    for (const key of ["local:start", "local:stop", "local:logs"]) {
      expect(await ui.find({ type: "Button", key })).toBeUndefined();
    }
    await ui.unmount();
  });
}

test("a Desktop session loaded from the main checkout acts on its own worktree", async ($, on) => {
  // The session's directory is a nested folder of another worktree; git says where its top is.
  const { calls } = scriptHost(
    on,
    (argv) =>
      argv.join(" ") === statusCommand
        ? { stdout: statusJson({ state: "stopped" }) }
        : undefined,
    {
      top: "/work/worktrees/branch-b",
      sessionDirectory: "/work/worktrees/branch-b/applications/web",
    },
  );
  const ui = await $.ui.mount({ ...PANE, surface: "desktop" });
  await ui.press({ key: "refresh" });
  await ui.press({ key: "local:start" });

  const cli = calls.filter(
    (call) => call.argv[1] === "scripts/worktree-dev.ts",
  );
  expect(cli.length).toBeGreaterThan(0);
  for (const call of cli) expect(call.cwd).toBe("/work/worktrees/branch-b");
  expect(calls.some((call) => call.cwd === root)).toBe(false);
  await ui.unmount();
});
