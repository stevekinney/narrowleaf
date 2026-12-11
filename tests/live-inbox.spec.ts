import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { tabTo } from "./support/keyboard.ts";
import {
  allowSockets,
  dropSocket,
  expectNotReloaded,
  field,
  inboxBadge,
  markPage,
  openLiveInbox,
  parseVersion,
  rows,
  rowsWith,
  selectionOf,
} from "./support/live-inbox.ts";
import {
  captureRemotely,
  connectRemoteClient,
} from "./support/remote-capture.ts";
import { test } from "./support/two-people.ts";

const draft = "Half a thought, still typing";
const updatedText = "Inbox updated";
const failedText = "Couldn’t update Inbox. Try again.";

function uniqueLabel(): string {
  return `Remote ${randomUUID().slice(0, 8)}`;
}

/** Puts a half-typed draft in the capture field, focused, with a selection in the middle of it. */
async function typeDraftWithSelection(page: Page): Promise<void> {
  await field(page).fill(draft);
  await field(page).focus();
  await field(page).evaluate((element) => {
    if (element instanceof HTMLInputElement) element.setSelectionRange(5, 9);
  });
}

async function expectDraftUntouched(page: Page): Promise<void> {
  await expect(field(page)).toHaveValue(draft);
  await expect(field(page)).toBeFocused();
  expect(await selectionOf(page)).toEqual([5, 9]);
}

async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test("a remote capture appears in the open Inbox and not in the other person's", async ({
  pair,
}) => {
  const { alex, sam } = pair;
  const alexWatch = await openLiveInbox(alex);
  const samWatch = await openLiveInbox(sam);
  await markPage(alex.page);
  let navigations = 0;
  alex.page.on("framenavigated", () => {
    navigations += 1;
  });
  await typeDraftWithSelection(alex.page);

  const label = uniqueLabel();
  await captureRemotely(alex, { title: label });

  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  await expect(alex.page.getByRole("status")).toHaveText(updatedText);
  await expect(inboxBadge(alex.page)).toContainText("1");
  await expectDraftUntouched(alex.page);
  await expectNotReloaded(alex.page);
  expect(navigations).toBe(0);
  // The first frame is the version on connecting; the second is the capture. Nothing else.
  expect(alexWatch.frames).toHaveLength(2);
  for (const frame of alexWatch.frames) {
    expect(Object.keys(JSON.parse(frame) as object)).toEqual(["version"]);
  }
  expect(parseVersion(alexWatch.frames[1])).toBeGreaterThan(
    parseVersion(alexWatch.frames[0]),
  );
  expect(alexWatch.reads).toHaveLength(1);

  // Sam: no row, no invalidation, no read.
  await sam.page.waitForTimeout(500);
  await expect(rowsWith(sam.page, label)).toHaveCount(0);
  expect(samWatch.frames).toHaveLength(1);
  expect(samWatch.reads).toHaveLength(0);

  // The draft Alex was typing can still be sent.
  await field(alex.page).press("Enter");
  await expect(rowsWith(alex.page, draft)).toHaveCount(1);
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  await expectNoSeriousViolations(alex.page);

  // The control: Sam's own capture updates Sam's Inbox, and Alex's stays as it was.
  const samLabel = uniqueLabel();
  await captureRemotely(sam, { title: samLabel });
  await expect(rowsWith(sam.page, samLabel)).toHaveCount(1);
  await expect(rowsWith(alex.page, samLabel)).toHaveCount(0);
  expect(samWatch.frames).toHaveLength(2);
});

test("keeps the draft and the focus order from the keyboard alone", async ({
  pair,
}) => {
  const { alex } = pair;
  await openLiveInbox(alex);
  await tabTo(alex.page, field(alex.page));
  await alex.page.keyboard.type(draft);
  const label = uniqueLabel();
  await captureRemotely(alex, { title: label });
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  await expect(field(alex.page)).toBeFocused();
  await expect(field(alex.page)).toHaveValue(draft);
  // Typing carries on where it was, and Tab goes on to the button and then the new first row.
  await alex.page.keyboard.type("!");
  await expect(field(alex.page)).toHaveValue(`${draft}!`);
  await alex.page.keyboard.press("Tab");
  await alex.page.keyboard.press("Tab");
  await expect(
    rows(alex.page).first().getByRole("checkbox", { name: label }),
  ).toBeFocused();
});

test("at 320 px the draft, selection and focus stay and nothing overflows", async ({
  pair,
}) => {
  const { alex } = pair;
  await alex.page.setViewportSize({ width: 320, height: 640 });
  await openLiveInbox(alex);
  await typeDraftWithSelection(alex.page);
  const label = uniqueLabel();
  await captureRemotely(alex, { title: label });
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  await expectDraftUntouched(alex.page);
  await expectNoOverflow(alex.page);
  await expectNoSeriousViolations(alex.page);
});

test("a replayed capture shows one row and sends no second invalidation", async ({
  pair,
}) => {
  const { alex } = pair;
  const watch = await openLiveInbox(alex);
  const label = uniqueLabel();
  const { id } = await captureRemotely(alex, { title: label });
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  await captureRemotely(alex, { title: label, id });
  await alex.page.waitForTimeout(800);
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  expect(watch.frames).toHaveLength(2);
  expect(watch.reads).toHaveLength(1);
});

test("a focused twentieth row stays focused, and the new first page waits for focus to leave", async ({
  pair,
}) => {
  const { alex } = pair;
  const watch = await openLiveInbox(alex, { seed: true });
  await expect(rows(alex.page)).toHaveCount(20);
  const twentieth = rows(alex.page).nth(19).getByRole("checkbox");
  const twentiethId = await twentieth.getAttribute("id");
  const firstTitle = await rows(alex.page).first().innerText();
  await twentieth.focus();

  const label = uniqueLabel();
  await captureRemotely(alex, { title: label });
  await expect.poll(() => watch.reads.length).toBe(1);
  await alex.page.waitForTimeout(500);
  await expect(twentieth).toBeFocused();
  await expect(rowsWith(alex.page, label)).toHaveCount(0);
  expect(await rows(alex.page).first().innerText()).toBe(firstTitle);

  await field(alex.page).focus();
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  await expect(alex.page.locator(`#${String(twentiethId)}`)).toHaveCount(0);
  await expect(rows(alex.page)).toHaveCount(20);
  await expect(alex.page.getByRole("status")).toHaveText(updatedText);
  await expect(field(alex.page)).toBeFocused();
});

test("a cursor page stays where it is and doesn't announce", async ({
  pair,
}) => {
  const { alex } = pair;
  const watch = await openLiveInbox(alex, { seed: true });
  await alex.page.getByRole("link", { name: /Older tasks/ }).click();
  await expect(alex.page).toHaveURL(/cursor=/);
  await expect(rows(alex.page)).toHaveCount(5);
  const address = alex.page.url();
  const readsBefore = watch.reads.length;

  const label = uniqueLabel();
  await captureRemotely(alex, { title: label });
  await expect.poll(() => watch.reads.length).toBe(readsBefore + 1);
  await alex.page.waitForTimeout(500);
  expect(alex.page.url()).toBe(address);
  await expect(rows(alex.page)).toHaveCount(5);
  await expect(rowsWith(alex.page, label)).toHaveCount(0);
  await expect(alex.page.getByRole("status")).not.toHaveText(updatedText);

  await alex.page.getByRole("link", { name: /Newest/ }).click();
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
});

test("a capture during a dropped connection is caught up once on reconnecting", async ({
  pair,
}) => {
  const { alex } = pair;
  const watch = await openLiveInbox(alex);
  await markPage(alex.page);
  const connections = watch.sockets.length;
  // Connecting a client takes a moment, so do it while the socket is still up.
  const remote = await connectRemoteClient(alex);
  await dropSocket(alex.page, { refuse: false });
  const label = uniqueLabel();
  await captureRemotely(remote, { title: label });
  await remote.dispose();
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  // The new connection's first frame reported a newer version than the page had: one read.
  expect(watch.sockets).toHaveLength(connections + 1);
  expect(watch.frames).toHaveLength(1);
  await alex.page.waitForTimeout(2500);
  expect(watch.reads).toHaveLength(1);
  expect(watch.frames).toHaveLength(1);
  await expectNotReloaded(alex.page);
});

test("a refused reconnect keeps trying and still catches up exactly once", async ({
  pair,
}) => {
  const { alex } = pair;
  const watch = await openLiveInbox(alex);
  const remote = await connectRemoteClient(alex);
  await dropSocket(alex.page, { refuse: true });
  const label = uniqueLabel();
  await captureRemotely(remote, { title: label });
  await remote.dispose();
  // A refused handshake reads the Inbox, which is how the page finds out it missed a capture.
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  await allowSockets(alex.page);
  // The next attempt connects, and its first frame is the version the page already has.
  await expect.poll(() => watch.frames.length, { timeout: 20_000 }).toBe(1);
  await alex.page.waitForTimeout(500);
  expect(watch.reads).toHaveLength(1);
});

test("a background read from an ended session shows the banner, keeps the draft and never navigates", async ({
  pair,
}) => {
  const { alex } = pair;
  const watch = await openLiveInbox(alex);
  await markPage(alex.page);
  await typeDraftWithSelection(alex.page);
  const remote = await connectRemoteClient(alex);
  // The page loses its session with no sign-out signal of its own, while the object still has
  // it open: the next invalidation makes the page read the Inbox, and the read says it ended.
  await alex.context.clearCookies();
  await captureRemotely(remote, { title: uniqueLabel() });
  await remote.dispose();

  const banner = alex.page
    .getByRole("alert")
    .filter({ hasText: "Your session ended" });
  await expect(banner).toBeVisible();
  await expect(alex.page).toHaveURL(/\/inbox$/);
  await expectDraftUntouched(alex.page);
  await expectNotReloaded(alex.page);
  expect(watch.reads).toHaveLength(1);
  await alex.page.waitForTimeout(1500);
  expect(watch.reads).toHaveLength(1);
  await expectNoSeriousViolations(alex.page);
});

test("a failing refresh retries, then offers Try again and keeps the page as it was", async ({
  pair,
}) => {
  const { alex } = pair;
  const watch = await openLiveInbox(alex);
  let failures = 3;
  await alex.page.route("**/inbox.data*", async (route) => {
    if (route.request().url().includes("live-refresh=1") && failures > 0) {
      failures -= 1;
      await route.abort();
      return;
    }
    await route.continue();
  });
  await typeDraftWithSelection(alex.page);
  const label = uniqueLabel();
  await captureRemotely(alex, { title: label });

  await expect(
    alex.page.getByText("Couldn’t update Inbox.", { exact: true }),
  ).toBeVisible({
    timeout: 15_000,
  });
  await expect(alex.page.getByRole("status")).toHaveText(failedText);
  expect(watch.reads).toHaveLength(3);
  await expect(rowsWith(alex.page, label)).toHaveCount(0);
  await expectDraftUntouched(alex.page);
  await expectNoSeriousViolations(alex.page);

  await alex.page.getByRole("button", { name: "Try again" }).click();
  await expect(rowsWith(alex.page, label)).toHaveCount(1);
  await expect(
    alex.page.getByText("Couldn’t update Inbox.", { exact: true }),
  ).toHaveCount(0);
  await expect(field(alex.page)).toHaveValue(draft);
});
