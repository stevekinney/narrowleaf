import { randomUUID } from "node:crypto";
import { expect, type TestInfo } from "@playwright/test";
import {
  draft,
  expectDraftUntouched,
  typeDraftWithSelection,
} from "./support/unsent-capture.ts";
import {
  expectNotReloaded,
  field,
  inboxBadge,
  markPage,
  openLiveInbox,
  parseVersion,
  rows,
  rowsWith,
  type SocketWatch,
} from "./support/live-inbox.ts";
import {
  captureOverMcp,
  connectClient,
  currentVersion,
  disconnectFromProfile,
  type ConnectedClient,
} from "./support/live-inbox-mcp-client.ts";
import { closeCallbackListeners } from "./support/oauth-client.ts";
import { test, type Pair, type Person } from "./support/two-people.ts";

// A real MCP call, end to end: the client authorized in Alex's own browser calls `capture_to_inbox`
// at /mcp with its bearer token, and Alex's already-open Inbox shows the row because the object
// published the new version to its update socket. The development capture route is never used.

const updatedText = "Inbox updated";
const settle = 800;

test.afterEach(async () => {
  await closeCallbackListeners();
});

type Scene = {
  alex: Person;
  sam: Person;
  alexWatch: SocketWatch;
  samWatch: SocketWatch;
  client: ConnectedClient;
  navigations: () => number;
};

function baseOf(testInfo: TestInfo): string {
  const baseURL = testInfo.project.use.baseURL;
  if (baseURL === undefined) throw new Error("There is no base URL.");
  return baseURL;
}

function uniqueTitle(): string {
  return `Over MCP ${randomUUID().slice(0, 8)}`;
}

/** Both Inboxes open and watched, Alex mid-draft, and a client connected through Alex's browser. */
async function openScene(
  { alex, sam }: Pair,
  testInfo: TestInfo,
  scope?: string,
): Promise<Scene> {
  const alexWatch = await openLiveInbox(alex);
  const samWatch = await openLiveInbox(sam);
  await markPage(alex.page);
  let count = 0;
  alex.page.on("framenavigated", () => {
    count += 1;
  });
  await typeDraftWithSelection(alex.page);
  const client = await connectClient(alex, {
    baseURL: baseOf(testInfo),
    ...(scope === undefined ? {} : { scope }),
  });
  // Connecting opened and closed other tabs; none of that may have touched the open Inbox.
  expect(alexWatch.frames).toHaveLength(1);
  return { alex, sam, alexWatch, samWatch, client, navigations: () => count };
}

async function expectInboxUntouched(scene: Scene): Promise<void> {
  const { alex } = scene;
  await expectDraftUntouched(alex.page);
  await expectNotReloaded(alex.page);
  await expect(alex.page).toHaveURL(/\/inbox$/);
  expect(scene.navigations()).toBe(0);
}

/** Nothing arrived for either person, and the object's version is what it was. */
async function expectNothingPublished(
  scene: Scene,
  version: number,
): Promise<void> {
  await scene.alex.page.waitForTimeout(settle);
  expect(scene.alexWatch.frames).toHaveLength(1);
  expect(scene.alexWatch.reads).toHaveLength(0);
  expect(scene.samWatch.frames).toHaveLength(1);
  expect(scene.samWatch.reads).toHaveLength(0);
  expect(await currentVersion(scene.alex)).toBe(version);
}

test("a real MCP capture appears in the open Inbox, with the draft kept, and not in Sam's", async ({
  pair,
}, testInfo) => {
  const scene = await openScene(pair, testInfo);
  const { alex, sam, alexWatch, samWatch, client } = scene;
  const before = await currentVersion(alex);
  const title = uniqueTitle();

  const added = await captureOverMcp(client, { id: randomUUID(), title });
  expect(added.status).toBe(200);
  expect(added.result?.isError).toBeUndefined();

  await expect(rowsWith(alex.page, title)).toHaveCount(1);
  await expect(alex.page.getByRole("status")).toHaveText(updatedText);
  await expect(inboxBadge(alex.page)).toContainText("1");
  await expectInboxUntouched(scene);
  // The first frame is the version on connecting; the second is the capture. Nothing else.
  expect(alexWatch.frames).toHaveLength(2);
  expect(
    Object.keys(JSON.parse(alexWatch.frames[1] ?? "null") as object),
  ).toEqual(["version"]);
  expect(parseVersion(alexWatch.frames[1])).toBeGreaterThan(before);
  expect(parseVersion(alexWatch.frames[1])).toBe(await currentVersion(alex));
  expect(alexWatch.reads).toHaveLength(1);

  await sam.page.waitForTimeout(settle);
  await expect(rowsWith(sam.page, title)).toHaveCount(0);
  expect(samWatch.frames).toHaveLength(1);
  expect(samWatch.reads).toHaveLength(0);
  await expect(field(sam.page)).toHaveValue("");

  // The draft Alex was typing can still be sent.
  await field(alex.page).press("Enter");
  await expect(rowsWith(alex.page, draft)).toHaveCount(1);
  await expect(rowsWith(alex.page, title)).toHaveCount(1);
  await client.dispose();
});

test("replaying the same id over MCP leaves one row, one version and no second invalidation", async ({
  pair,
}, testInfo) => {
  const scene = await openScene(pair, testInfo);
  const { alex, alexWatch, client } = scene;
  const id = randomUUID();
  const title = uniqueTitle();

  const first = await captureOverMcp(client, { id, title });
  expect(first.result?.isError).toBeUndefined();
  await expect(rowsWith(alex.page, title)).toHaveCount(1);
  const version = await currentVersion(alex);

  const replay = await captureOverMcp(client, { id, title });
  expect(replay.status).toBe(200);
  expect(replay.result?.isError).toBeUndefined();
  await alex.page.waitForTimeout(settle);
  await expect(rowsWith(alex.page, title)).toHaveCount(1);
  expect(alexWatch.frames).toHaveLength(2);
  expect(alexWatch.reads).toHaveLength(1);
  expect(await currentVersion(alex)).toBe(version);
  await expectInboxUntouched(scene);
  await client.dispose();
});

test("after Disconnect the issued token is refused and nothing is published", async ({
  pair,
}, testInfo) => {
  const scene = await openScene(pair, testInfo);
  const { alex, sam, client } = scene;
  const title = uniqueTitle();
  const worked = await captureOverMcp(client, { id: randomUUID(), title });
  expect(worked.result?.isError).toBeUndefined();
  await expect(rowsWith(alex.page, title)).toHaveCount(1);

  // Disconnecting is itself a write, so the version the refused call must leave alone is the one after it.
  await disconnectFromProfile(alex);
  const version = await currentVersion(alex);
  const samVersion = await currentVersion(sam);
  const frames = scene.alexWatch.frames.length;
  const reads = scene.alexWatch.reads.length;
  const alexRows = await rows(alex.page).allTextContents();
  const samRows = await rows(sam.page).allTextContents();

  const refusedTitle = uniqueTitle();
  const refused = await captureOverMcp(client, {
    id: randomUUID(),
    title: refusedTitle,
  });
  expect(refused.status).toBe(401);
  expect(refused.challenge).toContain('error="invalid_token"');

  await alex.page.waitForTimeout(settle);
  await expect(rowsWith(alex.page, refusedTitle)).toHaveCount(0);
  await expect(rowsWith(sam.page, refusedTitle)).toHaveCount(0);
  expect(scene.alexWatch.frames).toHaveLength(frames);
  expect(scene.alexWatch.reads).toHaveLength(reads);
  expect(scene.samWatch.frames).toHaveLength(1);
  expect(scene.samWatch.reads).toHaveLength(0);
  expect(await currentVersion(alex)).toBe(version);
  expect(await currentVersion(sam)).toBe(samVersion);
  // The whole list, not only the refused title, is what it was before the denied call.
  expect(await rows(alex.page).allTextContents()).toEqual(alexRows);
  expect(await rows(sam.page).allTextContents()).toEqual(samRows);
  await expectInboxUntouched(scene);
  await client.dispose();
});

test("a read-only grant gets insufficient_scope from capture_to_inbox and publishes nothing", async ({
  pair,
}, testInfo) => {
  const scene = await openScene(pair, testInfo, "mcp:read");
  const { alex, sam, client } = scene;
  const version = await currentVersion(alex);
  const title = uniqueTitle();

  const refused = await captureOverMcp(client, { id: randomUUID(), title });
  expect(refused.result?.isError).toBe(true);
  expect(refused.result?.structuredContent).toMatchObject({
    error: "insufficient_scope",
    status: 403,
  });

  await expectNothingPublished(scene, version);
  await expect(rowsWith(alex.page, title)).toHaveCount(0);
  await expect(rowsWith(sam.page, title)).toHaveCount(0);
  await expectInboxUntouched(scene);
  await client.dispose();
});
