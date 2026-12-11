import { describe, expect, test } from "claude-code/testing";

import {
  applyReading,
  describeCloudflare,
  matchEvidence,
  notConfiguredView,
  previewForRevision,
  readConfiguration,
} from "../library/cloudflare-evidence";
import { emptyCloudflare } from "../library/state";
import type { CloudflareSnapshot, CloudflareView, SmokeRecord } from "../types";
import { PANE, root, scriptHost } from "./support";

const firstSmoke: SmokeRecord = {
  environment: "production",
  versionId: "v-new",
  result: "pass",
  at: "2026-12-09T10:05:00Z",
  source: "smoke",
};
// Another environment, and a version that no longer serves: historical, never matched.
const secondSmoke: SmokeRecord = {
  environment: "preview",
  versionId: "v-old",
  result: "fail",
  at: "2026-12-09T09:00:00Z",
  source: "smoke",
};

const snapshot: CloudflareSnapshot = {
  environment: "production",
  worker: "narrowleaf",
  serving: [
    {
      versionId: "v-new",
      percentage: 90,
      createdAt: null,
      revision: "aaaaaaa1111",
    },
    {
      versionId: "v-old",
      percentage: 10,
      createdAt: null,
      revision: "bbbbbbb2222",
    },
  ],
  deployments: [
    { id: "d-1", createdAt: "2026-12-09T10:00:00Z", result: "success" },
  ],
  smoke: [
    firstSmoke,
    secondSmoke,
    {
      environment: "production",
      versionId: "v-gone",
      result: "pass",
      at: "2026-12-01T09:00:00Z",
      source: "smoke",
    },
  ],
};

describe("configuration", () => {
  test('an environment that is neither preview nor production is "not configured"', () => {
    expect(
      readConfiguration({
        cloudflareAccount: "a",
        cloudflareWorker: "w",
        cloudflareEnvironment: "staging",
      }),
    ).toEqual({
      missing: ["environment (preview or production)"],
    });
  });

  test("nothing selected reads production's Worker, with no account", () => {
    expect(readConfiguration({})).toEqual({
      configuration: {
        account: "",
        worker: "narrowleaf",
        environment: "production",
      },
    });
  });

  test("preview defaults to its own Worker, and an explicit Worker wins", () => {
    expect(readConfiguration({ cloudflareEnvironment: "Preview" })).toEqual({
      configuration: {
        account: "",
        worker: "narrowleaf-preview",
        environment: "preview",
      },
    });
    expect(
      readConfiguration({
        cloudflareEnvironment: "preview",
        cloudflareWorker: "w",
      }),
    ).toMatchObject({ configuration: { worker: "w" } });
  });

  test("preview and production are separate selections", () => {
    const preview = readConfiguration({
      cloudflareAccount: "a",
      cloudflareWorker: "w",
      cloudflareEnvironment: "Preview",
    });
    const production = readConfiguration({
      cloudflareAccount: "a",
      cloudflareWorker: "w",
      cloudflareEnvironment: "production",
    });
    expect(
      "configuration" in preview && preview.configuration.environment,
    ).toBe("preview");
    expect(
      "configuration" in production && production.configuration.environment,
    ).toBe("production");
  });
});

describe("matching smoke evidence", () => {
  const evidence = matchEvidence(snapshot);

  test("split traffic shows each serving version", () => {
    expect(
      evidence.versions.map((entry) => [
        entry.version.versionId,
        entry.version.percentage,
      ]),
    ).toEqual([
      ["v-new", 90],
      ["v-old", 10],
    ]);
  });

  test("smoke counts only for the same environment and version; the rest is historical", () => {
    expect(evidence.versions.map((entry) => entry.smoke)).toEqual([
      "pass",
      "unknown",
    ]);
    expect(
      evidence.historical.map(
        (record) => `${record.environment}/${record.versionId}`,
      ),
    ).toEqual(["preview/v-old", "production/v-gone"]);
  });

  test("a serving version with no evidence reads unknown, never pass", () => {
    const lines = describeCloudflare(
      {
        ...emptyCloudflare,
        status: "ok",
        snapshot: { ...snapshot, smoke: [] },
        observedAt: 1,
      },
      1,
    );
    expect(
      lines.rows.filter((row) => row.endsWith("smoke unknown")),
    ).toHaveLength(2);
    expect(lines.rows.some((row) => /pass/.test(row))).toBe(false);
  });

  test("a failed smoke for the serving version is shown as failed", () => {
    const failed = matchEvidence({
      ...snapshot,
      smoke: [{ ...firstSmoke, result: "fail" }],
    });
    expect(failed.versions[0]?.smoke).toBe("fail");
  });
});

describe("keeping the dated snapshot", () => {
  const good: CloudflareView = applyReading(
    emptyCloudflare,
    { kind: "ok", snapshot },
    1000,
  );

  test("a read records the snapshot and when", () => {
    expect(good).toMatchObject({
      status: "ok",
      observedAt: 1000,
      message: null,
    });
  });

  test("throttling keeps the snapshot, its date and says so", () => {
    const throttled = applyReading(
      good,
      { kind: "throttled", reason: "Cloudflare answered 429." },
      5000,
    );
    expect(throttled.snapshot).toEqual(snapshot);
    expect(throttled.observedAt).toBe(1000);
    expect(throttled.status).toBe("throttled");
    expect(describeCloudflare(throttled, 5000).status).toMatch(
      /Throttled; showing the last snapshot/,
    );
    expect(describeCloudflare(throttled, 5000).rows).toContain(
      "Cloudflare answered 429.",
    );
  });

  test("not being signed in keeps it too", () => {
    const view = applyReading(
      good,
      { kind: "unauthenticated", reason: "No Cloudflare credentials." },
      5000,
    );
    expect(view.snapshot).toEqual(snapshot);
    expect(view.status).toBe("unauthenticated");
  });

  test("becoming unconfigured keeps what was read", () => {
    expect(notConfiguredView(good, ["Worker"]).snapshot).toEqual(snapshot);
  });
});

describe("preview evidence for a revision", () => {
  const preview: CloudflareView = {
    ...emptyCloudflare,
    status: "ok",
    observedAt: 1,
    snapshot: {
      ...snapshot,
      environment: "preview",
      smoke: [
        {
          environment: "preview",
          versionId: "v-new",
          result: "pass",
          at: "x",
          source: "s",
        },
      ],
    },
  };
  test("exists only for a version built from that exact commit", () => {
    expect(previewForRevision(preview, "aaaaaaa1111")).toEqual({
      versionId: "v-new",
      smoke: "pass",
    });
    expect(previewForRevision(preview, "aaaaaaa1112")).toBeNull();
  });
  test("production evidence is never preview evidence", () => {
    expect(
      previewForRevision(
        { ...preview, snapshot, observedAt: 1 },
        "aaaaaaa1111",
      ),
    ).toBeNull();
  });
});

const wranglerPath = `${root}/applications/web/node_modules/.bin/wrangler`;
const newest = "abcdef1234567890";
const older = "01234567deadbeef";

/** What wrangler prints for the two reads, as the real CLI shapes its --json. */
function wranglerReplies(argv: readonly string[]) {
  if (argv[0] !== wranglerPath) return undefined;
  if (argv[1] === "deployments") {
    return {
      stdout: JSON.stringify([
        {
          id: "dep-1",
          created_on: "2026-12-09T11:55:05.000Z",
          versions: [
            { version_id: newest, percentage: 90 },
            { version_id: older, percentage: 10 },
          ],
        },
      ]),
    };
  }
  return {
    stdout: JSON.stringify([
      { id: newest, metadata: { created_on: "2026-12-09T11:55:05.000Z" } },
      { id: older, metadata: { created_on: "2026-12-09T11:00:05.000Z" } },
    ]),
  };
}

test("with nothing selected the tab reads production's Worker through wrangler, read-only", async ($, on) => {
  const { calls } = scriptHost(on, wranglerReplies);
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:cloudflare" });

  const wrangler = calls.filter((call) => call.argv[0] === wranglerPath);
  expect(wrangler.map((call) => call.argv.slice(1))).toEqual([
    ["deployments", "list", "--name", "narrowleaf", "--json"],
    ["versions", "list", "--name", "narrowleaf", "--json"],
  ]);
  expect(await ui.find({ type: "Text", text: "narrowleaf" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "production" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "Serving" })).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: "Recent deployments" }),
  ).toBeDefined();
  // Each row is a Box of separate Texts, so its text reads without spaces.
  expect(
    await ui.find({ type: "Box", text: /^90%abcdef125 min agosmoke unknown$/ }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Box", text: /^10%012345671 h agosmoke unknown$/ }),
  ).toBeDefined();
  expect(await ui.find({ type: "Text", text: /smoke pass/ })).toBeUndefined();
  await ui.unmount();
});

test(
  "preview reads the preview Worker",
  { options: { cloudflareEnvironment: "preview" } },
  async ($, on) => {
    const { calls } = scriptHost(on, wranglerReplies);
    const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
    await ui.press({ key: "tab:cloudflare" });
    expect(
      calls
        .filter((call) => call.argv[0] === wranglerPath)
        .map((call) => call.argv[4]),
    ).toEqual(["narrowleaf-preview", "narrowleaf-preview"]);
    await ui.unmount();
  },
);

// The manifest lists the environment's options, so the engine itself replaces any other value with
// the default before the mod reads it. The "not configured" words stay for readConfiguration's own
// callers (covered above); through the engine the tab reads production instead.
test(
  "an environment outside the manifest's choices reads as production, not as a guess",
  { options: { cloudflareEnvironment: "staging" } },
  async ($, on) => {
    const { calls } = scriptHost(on, wranglerReplies);
    const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
    await ui.press({ key: "tab:cloudflare" });

    expect(
      calls
        .filter((call) => call.argv[0] === wranglerPath)
        .map((call) => call.argv[4]),
    ).toEqual(["narrowleaf", "narrowleaf"]);
    expect(
      await ui.find({
        type: "Text",
        text: "Set the Cloudflare environment to preview or production.",
      }),
    ).toBeUndefined();
    await ui.unmount();
  },
);

test("wrangler that is not signed in says to log in, and offers no Explain", async ($, on) => {
  scriptHost(on, (argv) =>
    argv[0] === wranglerPath
      ? { exitCode: 1, stderr: "You are not logged in." }
      : undefined,
  );
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:cloudflare" });

  expect(
    await ui.find({
      type: "Text",
      text: "wrangler isn't signed in. Run `wrangler login`.",
    }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Button", key: "cloudflare:explain" }),
  ).toBeUndefined();
  await ui.unmount();
});

test("wrangler that cannot run says it could not read, instead of guessing", async ($, on) => {
  scriptHost(on, (argv) =>
    argv[0] === wranglerPath ? { error: "spawn ENOENT" } : undefined,
  );
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });
  await ui.press({ key: "tab:cloudflare" });

  expect(
    await ui.find({ type: "Text", text: /^Couldn't read Cloudflare/ }),
  ).toBeDefined();
  expect(await ui.find({ type: "Text", text: "Serving" })).toBeUndefined();
  expect(
    await ui.find({ type: "Button", key: "cloudflare:explain" }),
  ).toBeUndefined();
  await ui.unmount();
});

test("a build with no reader says so instead of guessing", async ($, on) => {
  scriptHost(on, () => undefined);
  const unwired: CloudflareView = {
    ...emptyCloudflare,
    status: "unwired",
    message: "No read-only Cloudflare reader is wired in this build.",
  };
  // Serve the stored view and open on its tab without a refresh, so the drawing is what is tested.
  on("state.get", (_, event, next) => {
    if (event.key === "tab") {
      return {
        value: { value: { shape: "tab-1", value: "cloudflare" }, version: 1 },
      };
    }
    return event.key === "cloudflare"
      ? {
          value: {
            value: { shape: "cloudflare-1", value: unwired },
            version: 1,
          },
        }
      : next(event);
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });

  expect(
    await ui.find({
      type: "Text",
      text: "No Cloudflare reader in this build.",
    }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Button", key: "cloudflare:explain" }),
  ).toBeUndefined();
  await ui.unmount();
});

test("a stored snapshot is drawn with its split traffic, unmatched smoke left out, and an Explain only for failure", async ($, on) => {
  scriptHost(on, () => undefined);
  const stored: CloudflareView = applyReading(
    emptyCloudflare,
    {
      kind: "ok",
      snapshot: {
        ...snapshot,
        smoke: [{ ...firstSmoke, result: "fail" }, secondSmoke],
      },
    },
    Date.parse("2026-12-09T12:00:05.000Z"),
  );
  // Serve the stored view and open on its tab without a refresh, so the drawing is what is tested.
  on("state.get", (_, event, next) => {
    if (event.key === "tab") {
      return {
        value: { value: { shape: "tab-1", value: "cloudflare" }, version: 1 },
      };
    }
    return event.key === "cloudflare"
      ? {
          value: {
            value: { shape: "cloudflare-1", value: stored },
            version: 1,
          },
        }
      : next(event);
  });
  const ui = await $.ui.mount({ ...PANE, surface: "terminal" });

  expect(await ui.find({ type: "Text", text: "narrowleaf" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "production" })).toBeDefined();
  expect(
    await ui.find({ type: "Box", text: /^90%v-newsmoke fail$/ }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Box", text: /^10%v-oldsmoke unknown$/ }),
  ).toBeDefined();
  // The preview failure for v-old is another environment's: it never marks the serving v-old.
  expect(await ui.findAll({ type: "Text", text: /smoke fail/ })).toHaveLength(
    1,
  );
  expect(
    await ui.find({ type: "Button", key: "cloudflare:explain" }),
  ).toBeDefined();
  await ui.unmount();
});
