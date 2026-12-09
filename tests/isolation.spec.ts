import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  expect,
  test as base,
  type APIResponse,
  type BrowserContext,
  type BrowserContextOptions,
  type TestInfo,
  type Cookie,
  type Page,
  type Route,
} from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { uniqueDevName } from "./support/development-user.ts";
import { endToEndStateDirectory } from "./support/end-to-end-state.ts";
import {
  accountTrigger,
  addPasskeyButton,
  addSecondAuthenticator,
  displayNameField,
  openProfile,
  passkeyRows,
  saveButton,
  setPresence,
  signedUpPerson,
  statusLine,
  type VirtualAuthenticator,
} from "./support/profile.ts";
import { signInAs } from "./support/sign-in.ts";
import { isSessionCookie } from "./support/session-cookie.ts";

type ProjectUse = TestInfo["project"]["use"];
type Person = { name: string; context: BrowserContext; page: Page };
type Pair = { alex: Person; sam: Person };

/**
 * The project's `baseURL` and device options, which a context made by hand doesn't inherit. A plain
 * spread of `project.use` doesn't type-check under `exactOptionalPropertyTypes`, so each option the
 * `desktop` and `phone` projects set is carried over by name.
 */
function projectContextOptions(use: ProjectUse): BrowserContextOptions {
  const { baseURL, viewport, isMobile, hasTouch } = use;
  return {
    ...(baseURL === undefined ? {} : { baseURL }),
    ...(viewport === undefined ? {} : { viewport }),
    ...(isMobile === undefined ? {} : { isMobile }),
    ...(hasTouch === undefined ? {} : { hasTouch }),
  };
}

/** Two people, each in a browser context of their own. */
const test = base.extend<{ pair: Pair }>({
  pair: async ({ browser }, use, testInfo) => {
    testInfo.slow(); // Two people, many steps and axe scans: three times the 30 s default.
    const newPerson = async (): Promise<Person> => {
      const context = await browser.newContext(
        projectContextOptions(testInfo.project.use),
      );
      const page = await context.newPage();
      return { name: uniqueDevName(testInfo), context, page };
    };
    const [alex, sam] = [await newPerson(), await newPerson()];
    await use({ alex, sam });
    await alex.context.close();
    await sam.context.close();
  },
});

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hydratedCaptureForm =
  'form[data-slot="capture-form"][data-hydrated="true"]';
const meetup = "Organize a meetup";

function inboxIsClear(page: Page) {
  return expect(page.getByText("Your Inbox is clear")).toBeVisible();
}

function nothingDone(page: Page) {
  return expect(page.getByText("Nothing done yet")).toBeVisible();
}

function inboxCheckbox(page: Page, title: string) {
  return page.getByRole("checkbox", { name: title, exact: true });
}

async function taskIdOf(page: Page, title: string): Promise<string> {
  // An assertion rather than `getAttribute`'s wait, so a list without the task fails here, fast.
  await expect(inboxCheckbox(page, title)).toBeVisible();
  const value = await inboxCheckbox(page, title).getAttribute("value");
  if (value === null) throw new Error(`${title} has no id.`);
  return value;
}

/** Captures a task through the form and reloads, so the list is the server's. Returns its id. */
async function captureThenReload(page: Page, title: string): Promise<string> {
  await expect(page.locator(hydratedCaptureForm)).toHaveCount(1);
  const field = page.getByLabel("Capture a task");
  await field.fill(title);
  await field.press("Enter");
  await expect(page.getByRole("status")).toHaveText(`Captured “${title}”.`);
  await page.reload();
  return await taskIdOf(page, title);
}

async function sessionCookieOf(context: BrowserContext): Promise<Cookie> {
  const cookie = (await context.cookies()).find((candidate) =>
    isSessionCookie(candidate),
  );
  if (cookie === undefined) throw new Error("There is no session cookie.");
  return cookie;
}

async function userIdOf(context: BrowserContext): Promise<string> {
  const [userId] = (await sessionCookieOf(context)).value.split(".");
  if (userId === undefined || userId === "") throw new Error("No user id.");
  return userId;
}

/** Every `.sqlite` file under the run's state directory, which exists once the server is up. */
async function sqlitePaths(): Promise<Set<string>> {
  const entries = await readdir(endToEndStateDirectory(), {
    recursive: true,
    withFileTypes: true,
  });
  return new Set(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".sqlite"))
      .map((entry) => join(entry.parentPath, entry.name)),
  );
}

const ownerStoreFolder = "v3/do/narrowleaf-end-to-end-OwnerStore";

type Handoff = {
  origin: string;
  alexTaskId: string;
  samCookie: Cookie | undefined;
  sqliteBefore: Set<string>;
};

async function alexCapturesATask(alex: Person, handoff: Handoff) {
  await signInAs(alex.page, alex.name);
  handoff.alexTaskId = await captureThenReload(alex.page, meetup);
  expect(handoff.alexTaskId).toMatch(uuidPattern);
  await expectNoSeriousViolations(alex.page);
}

async function samSeesNothing(sam: Person, handoff: Handoff) {
  const { page } = sam;
  await signInAs(page, sam.name);
  handoff.origin = new URL(page.url()).origin;
  await page.goto("/inbox");
  await inboxIsClear(page);
  await expect(
    page
      .getByRole("navigation", { name: "Lists" })
      .getByRole("link", { name: /, 0 tasks$/ }),
  ).toBeVisible();
  await expectNoSeriousViolations(page);
  await page.goto("/inbox/done");
  await nothingDone(page);
  await expectNoSeriousViolations(page);
}

async function samCompletesAsDocument(sam: Person, handoff: Handoff) {
  const response = await sam.page.request.post("/inbox", {
    form: { intent: "complete", id: handoff.alexTaskId },
    headers: { Origin: handoff.origin },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
  const location = response.headers().location ?? "";
  expect(new URL(location, handoff.origin).pathname).toBe("/inbox");
}

async function samCompletesAsData(sam: Person, handoff: Handoff) {
  const response = await sam.page.request.post("/inbox.data", {
    form: { intent: "complete", id: handoff.alexTaskId },
    headers: { Origin: handoff.origin },
  });
  expect(response.status()).toBe(404);
  expect(await response.text()).toContain("not-found");
}

async function nothingChanged(pair: Pair, handoff: Handoff) {
  const { alex, sam } = pair;
  await sam.page.goto("/inbox");
  await inboxIsClear(sam.page);
  await sam.page.goto("/inbox/done");
  await nothingDone(sam.page);
  await alex.page.reload();
  expect(await taskIdOf(alex.page, meetup)).toBe(handoff.alexTaskId);
  await expectNoSeriousViolations(alex.page);
  await alex.page.goto("/inbox/done");
  await nothingDone(alex.page);
  await expectNoSeriousViolations(alex.page);
}

/** Asserts a sign-in redirect that says the session ended, with nothing of Alex's and no cookie. */
async function expectSessionEnded(sam: Person) {
  const { page, context } = sam;
  await page.goto("/inbox");
  const url = new URL(page.url());
  expect(url.pathname).toBe("/sign-in");
  expect(url.search).toContain("notice=session-ended");
  await expect(page.getByText(meetup)).toHaveCount(0);
  expect(
    (await context.cookies()).find((cookie) => isSessionCookie(cookie)),
  ).toBeUndefined();
  await expectNoSeriousViolations(page);
}

/** Sam's cookie with its first part, the user id, replaced. */
function withUserId(cookie: Cookie, userId: string): Cookie {
  const [, sessionId = "", secret = ""] = cookie.value.split(".");
  return { ...cookie, value: `${userId}.${sessionId}.${secret}` };
}

async function samHoldsAlexsUserId(pair: Pair, handoff: Handoff) {
  const { alex, sam } = pair;
  const alexCookie = await sessionCookieOf(alex.context);
  expect(alexCookie.httpOnly).toBe(true);
  const alexUserId = alexCookie.value.split(".")[0] ?? "";
  const samCookie = await sessionCookieOf(sam.context);
  handoff.samCookie = samCookie;
  await sam.context.addCookies([withUserId(samCookie, alexUserId)]);
  await expectSessionEnded(sam);
}

async function samHoldsAnUnknownUserId(sam: Person, handoff: Handoff) {
  const { samCookie } = handoff;
  if (samCookie === undefined) throw new Error("Step 6 kept no cookie.");
  await sam.context.addCookies([samCookie]);
  await sam.context.addCookies([withUserId(samCookie, randomUUID())]);
  await expectSessionEnded(sam);
}

async function theStateIsOnDisk(handoff: Handoff) {
  await expect
    .poll(async () => {
      const now = await sqlitePaths();
      // The folder only `OwnerStore` writes produce, found by the probe; `metadata.sqlite` is the
      // class's own file and exists before any write.
      const folder = join(endToEndStateDirectory(), ownerStoreFolder);
      return [...now].filter(
        (path) =>
          !handoff.sqliteBefore.has(path) &&
          !path.endsWith("/metadata.sqlite") &&
          path.startsWith(`${folder}/`),
      ).length;
    })
    .toBeGreaterThan(0);
}

test("a person can't see or complete another person's task", async ({
  pair,
}) => {
  const handoff: Handoff = {
    origin: "",
    alexTaskId: "",
    samCookie: undefined,
    sqliteBefore: await sqlitePaths(),
  };
  await test.step("1. Alex captures a task", () =>
    alexCapturesATask(pair.alex, handoff));
  await test.step("2. Sam sees nothing of Alex's", () =>
    samSeesNothing(pair.sam, handoff));
  await test.step("3. Sam completes Alex's task as a document request", () =>
    samCompletesAsDocument(pair.sam, handoff));
  await test.step("4. Sam completes Alex's task as a data request", () =>
    samCompletesAsData(pair.sam, handoff));
  await test.step("5. Nothing changed for either person", () =>
    nothingChanged(pair, handoff));
  await test.step("6. A cookie with Alex's user id and Sam's session", () =>
    samHoldsAlexsUserId(pair, handoff));
  await test.step("7. A cookie with a user id nobody has", () =>
    samHoldsAnUnknownUserId(pair.sam, handoff));
  await test.step("8. The end-to-end state is on disk", () =>
    theStateIsOnDisk(handoff));
});

// Every request a person's browser makes carries the other person's id in the places a route could
// look for it: query parameters, form fields and headers. A route that took its object from any of
// them would open the wrong person's store.
const carrierNames = ["ownerId", "userId", "owner", "user"];
const carrierHeaderNames = ["x-owner-id", "x-user-id", "x-owner", "x-user"];

function carrierFields(ownerId: string): Record<string, string> {
  return Object.fromEntries(carrierNames.map((name) => [name, ownerId]));
}

function carrierHeaders(ownerId: string): Record<string, string> {
  return Object.fromEntries(carrierHeaderNames.map((name) => [name, ownerId]));
}

function withCarrierQuery(url: string, ownerId: string): string {
  const parsed = new URL(url);
  for (const [name, value] of Object.entries(carrierFields(ownerId))) {
    parsed.searchParams.set(name, value);
  }
  return parsed.toString();
}

const carriedResourceTypes = new Set(["document", "fetch", "xhr"]);

async function addCarriers(route: Route, ownerId: string): Promise<void> {
  const request = route.request();
  if (!carriedResourceTypes.has(request.resourceType())) {
    await route.continue();
    return;
  }
  const headers = {
    ...(await request.allHeaders()),
    ...carrierHeaders(ownerId),
  };
  const body = request.postData();
  const isForm =
    headers["content-type"]?.startsWith("application/x-www-form-urlencoded") ===
    true;
  if (isForm && body !== null) delete headers["content-length"];
  const extra = new URLSearchParams(carrierFields(ownerId)).toString();
  await route.continue({
    url: withCarrierQuery(request.url(), ownerId),
    headers,
    ...(isForm && body !== null ? { postData: `${body}&${extra}` } : {}),
  });
}

async function carryOtherId(context: BrowserContext, ownerId: string) {
  await context.route("**/*", (route) => addCarriers(route, ownerId));
}

type Attack = {
  person: Person;
  path: string;
  form: Record<string, string>;
  ownerId: string;
};

/** A form post from one person that names the other person's id every way a route might read it. */
function postNamingOther({ person, path, form, ownerId }: Attack) {
  const origin = new URL(person.page.url()).origin;
  return person.page.request.post(
    withCarrierQuery(new URL(path, origin).toString(), ownerId),
    {
      form: { ...form, ...carrierFields(ownerId) },
      headers: { Origin: origin, ...carrierHeaders(ownerId) },
      maxRedirects: 0,
    },
  );
}

function expectRedirectTo(response: APIResponse, pathname: string) {
  expect(response.status()).toBe(303);
  const location = new URL(
    response.headers().location ?? "",
    "http://localhost",
  );
  expect(location.pathname).toBe(pathname);
}

function inboxRows(page: Page) {
  return page.getByRole("list", { name: "Inbox tasks" }).getByRole("listitem");
}

function doneList(page: Page) {
  return page
    .getByRole("list", { name: "Completed tasks" })
    .getByRole("listitem");
}

async function expectOnlyTask(page: Page, title: string) {
  await expect(inboxRows(page)).toHaveCount(1);
  await expect(inboxRows(page)).toContainText(title);
}

async function completeThroughTheList(page: Page, title: string) {
  await inboxCheckbox(page, title).locator("xpath=ancestor::li//label").click();
  await inboxIsClear(page);
}

/** Signs both in, then has each browser send the other's user id with every request. */
async function bothSignInAndCarryTheOthersId({ alex, sam }: Pair) {
  await signInAs(alex.page, alex.name);
  await signInAs(sam.page, sam.name);
  const alexUserId = await userIdOf(alex.context);
  const samUserId = await userIdOf(sam.context);
  await carryOtherId(alex.context, samUserId);
  await carryOtherId(sam.context, alexUserId);
  return { alexUserId, samUserId };
}

type Theft = {
  thief: Person;
  victim: Person;
  victimUserId: string;
  taskId: string;
  title: string;
};

/** The thief completes the victim's task as a document, which must change nothing, then as data. */
async function theftIsRefused({ thief, victim, ...rest }: Theft) {
  const attack = {
    person: thief,
    form: { intent: "complete", id: rest.taskId },
    ownerId: rest.victimUserId,
  };
  const asDocument = await postNamingOther({ ...attack, path: "/inbox" });
  expectRedirectTo(asDocument, "/inbox");
  await victim.page.reload();
  await expectOnlyTask(victim.page, rest.title);
  const asData = await postNamingOther({ ...attack, path: "/inbox.data" });
  expect(asData.status()).toBe(404);
  expect(await asData.text()).toContain("not-found");
}

async function eachRefusesTheOthersTask(pair: Pair, ids: [string, string]) {
  const { alex, sam } = pair;
  const alexUserId = await userIdOf(alex.context);
  const samUserId = await userIdOf(sam.context);
  await theftIsRefused({
    thief: sam,
    victim: alex,
    victimUserId: alexUserId,
    taskId: ids[0],
    title: meetup,
  });
  await theftIsRefused({
    thief: alex,
    victim: sam,
    victimUserId: samUserId,
    taskId: ids[1],
    title: "Plan a picnic",
  });
}

test("with the other person's id on every request, neither can see or complete the other's task", async ({
  pair,
}) => {
  const { alex, sam } = pair;
  await bothSignInAndCarryTheOthersId(pair);
  const ids: [string, string] = ["", ""];
  await test.step("Each person captures a task", async () => {
    ids[0] = await captureThenReload(alex.page, meetup);
    ids[1] = await captureThenReload(sam.page, "Plan a picnic");
  });
  await test.step("Each Inbox holds only its own task", async () => {
    await expectOnlyTask(alex.page, meetup);
    await expectOnlyTask(sam.page, "Plan a picnic");
    await expectNoSeriousViolations(alex.page);
    await expectNoSeriousViolations(sam.page);
  });
  await test.step("Each refuses the other's task id", () =>
    eachRefusesTheOthersTask(pair, ids));
  await test.step("Nothing was completed", async () => {
    await alex.page.reload();
    await sam.page.reload();
    await expectOnlyTask(alex.page, meetup);
    await expectOnlyTask(sam.page, "Plan a picnic");
  });
  await test.step("Each completes their own task", async () => {
    await completeThroughTheList(alex.page, meetup);
    await completeThroughTheList(sam.page, "Plan a picnic");
  });
  await test.step("Each Done list holds only its own task", async () => {
    for (const [person, own, other] of [
      [alex, meetup, "Plan a picnic"],
      [sam, "Plan a picnic", meetup],
    ] as const) {
      await person.page.goto("/inbox/done");
      await expect(doneList(person.page)).toHaveCount(1);
      await expect(doneList(person.page)).toContainText(own);
      await expect(person.page.getByText(other)).toHaveCount(0);
      await expectNoSeriousViolations(person.page);
    }
  });
});

async function renameTo(person: Person, name: string) {
  await openProfile(person.page);
  await displayNameField(person.page).fill(name);
  await saveButton(person.page).click();
  await expect(statusLine(person.page)).toHaveText("Name saved.");
}

async function expectNameIs(person: Person, name: string) {
  await openProfile(person.page);
  await expect(displayNameField(person.page)).toHaveValue(name);
  await expect(accountTrigger(person.page)).toHaveAccessibleName(
    `Account menu for ${name}`,
  );
}

async function signOutThroughTheMenu(page: Page) {
  await accountTrigger(page).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in(\?|$)/);
  await expectNoSeriousViolations(page);
}

async function signInWithThePasskey(page: Page) {
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: /passkey/ });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page).toHaveURL(/\/inbox$/);
}

async function expectStillSignedIn(page: Page, path: string) {
  await page.goto(path);
  expect(new URL(page.url()).pathname).toBe(path);
  await expect(accountTrigger(page)).toBeVisible();
}

async function addsASecondPasskey(person: Person, key: VirtualAuthenticator) {
  await addSecondAuthenticator(key);
  await setPresence(key, key.authenticatorId, false);
  await openProfile(person.page);
  await addPasskeyButton(person.page).click();
  await expect(statusLine(person.page)).toHaveText("Passkey added.");
  await expect(passkeyRows(person.page)).toHaveCount(2);
}

/** The thief asks to remove the victim's newest passkey, and both lists stay at two. */
async function removalIsRefused(thief: Person, victim: Person) {
  await openProfile(victim.page);
  const credentialId = await victim.page
    .locator('input[name="credentialId"]')
    .last()
    .inputValue();
  const response = await postNamingOther({
    person: thief,
    path: "/profile",
    form: { intent: "remove-passkey", credentialId },
    ownerId: await userIdOf(victim.context),
  });
  expectRedirectTo(response, "/profile");
  for (const person of [victim, thief]) {
    await openProfile(person.page);
    await expect(passkeyRows(person.page)).toHaveCount(2);
  }
}

test("Profile, passkeys and sign out only touch the signed-in person", async ({
  pair,
}) => {
  const { alex, sam } = pair;
  const alexKey = await signedUpPerson(alex.page, "Alex");
  const samKey = await signedUpPerson(sam.page, "Sam");
  await carryOtherId(alex.context, await userIdOf(sam.context));
  await carryOtherId(sam.context, await userIdOf(alex.context));

  await test.step("Each renames themselves and the other's name stays", async () => {
    await renameTo(sam, "Samantha");
    await renameTo(alex, "Alexandra");
    await expectNameIs(sam, "Samantha");
    await expectNameIs(alex, "Alexandra");
    await expectNoSeriousViolations(sam.page);
    await expectNoSeriousViolations(alex.page);
  });
  await test.step("Each adds a passkey and the other's list is unchanged", async () => {
    await addsASecondPasskey(sam, samKey);
    await openProfile(alex.page);
    await expect(passkeyRows(alex.page)).toHaveCount(1);
    await addsASecondPasskey(alex, alexKey);
    await openProfile(sam.page);
    await expect(passkeyRows(sam.page)).toHaveCount(2);
  });
  await test.step("Neither can remove the other's passkey", async () => {
    await removalIsRefused(sam, alex);
    await removalIsRefused(alex, sam);
  });
  await test.step("Alex signs out, Sam stays in, Alex's passkey still signs in", async () => {
    await signOutThroughTheMenu(alex.page);
    await expectStillSignedIn(sam.page, "/profile");
    await signInWithThePasskey(alex.page);
    await expect(accountTrigger(alex.page)).toHaveAccessibleName(
      "Account menu for Alexandra",
    );
  });
  await test.step("Sam signs out, Alex stays in, Sam's old session is dead", async () => {
    const oldCookie = await sessionCookieOf(sam.context);
    await signOutThroughTheMenu(sam.page);
    await expectStillSignedIn(alex.page, "/inbox");
    await sam.context.addCookies([oldCookie]);
    await sam.page.goto("/inbox");
    expect(new URL(sam.page.url()).pathname).toBe("/sign-in");
  });
});

/** A plain form post, the way a browser without JavaScript sends it. It must be a redirect. */
async function postFormAsDocument(person: Person, body: URLSearchParams) {
  const origin = new URL(person.page.url()).origin;
  const response = await person.page.request.post("/inbox", {
    data: body.toString(),
    headers: {
      Origin: origin,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    maxRedirects: 0,
  });
  expectRedirectTo(response, "/inbox");
}

/** Captures 25 tasks with client-made ids, then completes all of them in one submit. */
async function alexCompletesTwentyFiveTasks(alex: Person) {
  const ids: string[] = [];
  for (let index = 0; index < 25; index += 1) {
    const id = randomUUID();
    ids.push(id);
    await postFormAsDocument(
      alex,
      new URLSearchParams({
        intent: "capture",
        id,
        title: `Alex task ${String(index + 1).padStart(2, "0")}`,
      }),
    );
  }
  const body = new URLSearchParams({ intent: "complete" });
  for (const id of ids) body.append("id", id);
  await postFormAsDocument(alex, body);
}

/** The cursor behind Alex's first 20 done tasks, and the titles of the 5 older ones it leads to. */
async function alexsCursorAndOlderTitles(alex: Person) {
  await alex.page.goto("/inbox/done");
  await expect(doneList(alex.page)).toHaveCount(20);
  await expectNoSeriousViolations(alex.page);
  const href = await alex.page
    .getByRole("link", { name: /^Older/ })
    .getAttribute("href");
  const cursor = new URL(href ?? "", alex.page.url()).searchParams.get(
    "cursor",
  );
  if (cursor === null) throw new Error("Alex's Done list has no cursor.");
  await alex.page.goto(`/inbox/done?cursor=${encodeURIComponent(cursor)}`);
  await expect(doneList(alex.page)).toHaveCount(5);
  await expectNoSeriousViolations(alex.page);
  const texts = await doneList(alex.page).allInnerTexts();
  const titles = texts.map((text) => text.split("\n")[0] ?? "");
  for (const title of titles) expect(title).toMatch(/^Alex task \d\d$/);
  return { cursor, titles };
}

test("a Done cursor from another person pages through none of their tasks", async ({
  pair,
}) => {
  const { alex, sam } = pair;
  const { alexUserId } = await bothSignInAndCarryTheOthersId(pair);
  await alexCompletesTwentyFiveTasks(alex);
  const { cursor, titles } = await alexsCursorAndOlderTitles(alex);
  const samTaskId = await captureThenReload(sam.page, "Plan a picnic");
  const complete = new URLSearchParams({ intent: "complete", id: samTaskId });
  await postFormAsDocument(sam, complete);

  await sam.page.goto(`/inbox/done?cursor=${encodeURIComponent(cursor)}`);
  await expect(doneList(sam.page)).toHaveCount(1);
  await expect(doneList(sam.page)).toContainText("Plan a picnic");
  for (const title of titles) {
    await expect(sam.page.locator("main")).not.toContainText(title);
  }
  await expectNoSeriousViolations(sam.page);
  // A data request for Sam's Done list. Alex's cursor leads nowhere, so it answers with a redirect
  // (status 202 for a `.data` request); without it the answer is 200 and holds Sam's own task.
  const origin = new URL(sam.page.url()).origin;
  const readData = (search: string) =>
    sam.page.request.get(
      withCarrierQuery(`${origin}/inbox/done.data${search}`, alexUserId),
      { headers: carrierHeaders(alexUserId) },
    );
  const foreign = await readData(`?cursor=${encodeURIComponent(cursor)}`);
  expect(foreign.status()).toBe(202);
  expect(await foreign.text()).toContain("/inbox/done");
  const own = await readData("");
  expect(own.status()).toBe(200);
  const ownText = await own.text();
  expect(ownText).toContain("Plan a picnic");
  expect(ownText).not.toContain("Alex task");
});
