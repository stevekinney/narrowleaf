// Drives the steel thread against the deployed Worker with Playwright's library API and Chromium's
// virtual authenticator: create an account, capture, complete, sign out and in, add and remove a
// passkey, and prove a second account sees none of it. Run as
// `NARROWLEAF_PRODUCTION_INVITE_CODE=… pnpm run verify:production -- <base URL> --screenshots <directory> --run <n>`.
// The invite code is read only from the environment, and everything the script prints or throws
// passes through `redact` (documentation/steel-thread-contract.md, "Production checks").
import { mkdir } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  chromium,
  expect as baseExpect,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Locator,
  type Page,
} from "@playwright/test";

/** Playwright's default of five seconds is too short for a cold Worker. */
const expect = baseExpect.configure({ timeout: 20_000 });

export const inviteCodeVariable = "NARROWLEAF_PRODUCTION_INVITE_CODE";

export const usage =
  "Usage: NARROWLEAF_PRODUCTION_INVITE_CODE=… pnpm run verify:production -- https://narrowleaf.<subdomain>.workers.dev --screenshots <directory> --run <n>";

const optionsWithValues = new Set(["--screenshots", "--run"]);

/** The first argument that is neither a literal `--` nor an option or the value of one. */
function findBaseUrl(argv: string[]): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined || argument === "--") continue;
    if (optionsWithValues.has(argument)) {
      index += 1;
      continue;
    }
    return argument;
  }
  return undefined;
}

/** Reads the base URL and the invite code. Neither error message contains the code. */
export function readProductionArguments(
  argv: string[],
  environment: Record<string, string | undefined>,
): { baseUrl: string; inviteCode: string } {
  const candidate = findBaseUrl(argv);
  if (candidate === undefined || !candidate.startsWith("https://")) {
    throw new Error(usage);
  }
  const inviteCode = environment[inviteCodeVariable];
  if (inviteCode === undefined || inviteCode === "") {
    throw new Error(`Set ${inviteCodeVariable} to the production invite code.`);
  }
  return { baseUrl: candidate.replace(/\/+$/, ""), inviteCode };
}

/** Replaces every occurrence of the secret. An empty secret leaves the text alone. */
export function redact(text: string, secret: string): string {
  return secret === "" ? text : text.replaceAll(secret, "[invite code]");
}

/** Redacts first and cuts second, so a cut can never leave a fragment of the secret. */
export function redactAndClip(
  text: string,
  secret: string,
  limit: number,
): string {
  return redact(text, secret).slice(0, limit);
}

export type AccountOutcome = "created" | "not created" | "possibly created";

type Account = { name: string; outcome: AccountOutcome };

export type FinishRecord = { status: number; cfRay: string };

type Session = {
  context: BrowserContext;
  page: Page;
  cdp: CDPSession;
  authenticatorId: string;
  signUpFinish: FinishRecord | null;
};

export type JourneyOptions = {
  baseUrl: string;
  inviteCode: string;
  /** A directory outside the repository, or `null` for no screenshot. */
  screenshotDirectory: string | null;
  run: number;
  emit: (line: string) => void;
  /** The wait before the second sign-up, which keeps both under the per-address limit. */
  secondAccountDelayMilliseconds: number;
};

type Journey = {
  options: JourneyOptions;
  browser: Browser;
  pages: Page[];
  accounts: Account[];
  findings: string[];
};

const inviteErrorText = "That invite code isn't right. Check it and try again.";
const alreadyHereText =
  "Passkey not added. This device already has one for Narrowleaf.";
const hydratedForm = 'form[data-slot="capture-form"][data-hydrated="true"]';
const taskTitle = "Organize a meetup";

function authenticatorOptions(transport: "internal" | "usb") {
  return {
    protocol: "ctap2",
    transport,
    hasResidentKey: true,
    hasUserVerification: true,
    isUserVerified: true,
    automaticPresenceSimulation: true,
  } as const;
}

function accountName(journey: Journey, which: "one" | "two"): string {
  const base = `Production check ${which}`;
  const { run } = journey.options;
  return run === 1 ? base : `${base} run ${String(run)}`;
}

function isInbox(url: URL): boolean {
  return url.pathname === "/inbox";
}

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((done) => setTimeout(done, milliseconds));

async function openSession(
  journey: Journey,
  contextOptions: { forcedColors?: "active" },
): Promise<Session> {
  const context = await journey.browser.newContext({
    baseURL: journey.options.baseUrl,
    timezoneId: "UTC",
    ...contextOptions,
  });
  context.setDefaultTimeout(30_000);
  const page = await context.newPage();
  journey.pages.push(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send(
    "WebAuthn.addVirtualAuthenticator",
    { options: authenticatorOptions("internal") },
  );
  return { context, page, cdp, authenticatorId, signUpFinish: null };
}

/** Resolves with the sign-up's finish response, or `null` if none arrives. */
function watchFinish(page: Page): Promise<FinishRecord | null> {
  return page
    .waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/auth/passkey/finish" &&
        response.request().method() === "POST",
      { timeout: 45_000 },
    )
    .then(
      (response) => ({
        status: response.status(),
        cfRay: response.headers()["cf-ray"] ?? "",
      }),
      () => null,
    );
}

export type SettledSignUp = "inbox" | "invite error" | "timeout";

function settleSignUp(page: Page): Promise<SettledSignUp> {
  return Promise.any([
    page.waitForURL(isInbox, { timeout: 15_000 }).then(() => "inbox" as const),
    page
      .getByText(inviteErrorText)
      .waitFor({ timeout: 15_000 })
      .then(() => "invite error" as const),
  ]).catch(() => "timeout" as const);
}

/**
 * The statuses of `/auth/passkey/finish` that come before anything is created: 400 (the route's
 * `jsonError`: `verification_failed`, `attempt_missing`, `attempt_expired`, `unsupported_purpose`),
 * 422 (`jsonFieldErrors`, the wrong invite code) and 429 (the rate limit). Each returns from
 * `finishSignUp` or `finish` before `completeSignIn` runs, and `completeSignIn` is what initializes
 * the user and links its identity.
 */
const statusesBeforeCreation = new Set([400, 422, 429]);

/**
 * Whether the account exists. Only a 200, or landing on the Inbox, is a confirmed account, and only
 * a response known to precede creation is `not created`. Any other answer is ambiguous: a 5xx can
 * come after `findOrCreateUser` committed the account and `createSession` failed, and a network
 * failure or a timeout says nothing. Those are `possibly created`.
 */
export function classifyAccount(
  settled: SettledSignUp,
  record: FinishRecord | null,
): AccountOutcome {
  if (record?.status === 200 || settled === "inbox") return "created";
  if (record === null) {
    return settled === "invite error" ? "not created" : "possibly created";
  }
  return statusesBeforeCreation.has(record.status)
    ? "not created"
    : "possibly created";
}

function describeFinish(record: FinishRecord | null): string {
  return record === null
    ? "no finish response seen"
    : `finish status ${String(record.status)}`;
}

/** The create-account form, from the first load to the Inbox. Records what happened to the account. */
async function createAccount(
  journey: Journey,
  session: Session,
  name: string,
): Promise<void> {
  const { page } = session;
  await page.goto("/create-account");
  await page.locator('form[data-hydrated="true"]').waitFor();
  const button = page.getByRole("button", {
    name: "Create a passkey and continue",
  });
  await expect(button).toBeEnabled();
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Invite code").fill(journey.options.inviteCode);
  const finish = watchFinish(page);
  await button.click();
  const settled = await settleSignUp(page);
  const record =
    settled === "invite error"
      ? null
      : await Promise.race([finish, sleep(3000).then(() => null)]);
  journey.accounts.push({ name, outcome: classifyAccount(settled, record) });
  session.signUpFinish = record;
  journey.options.emit(`SIGNUP ${name}: ${describeFinish(record)}`);
  if (settled === "invite error") {
    throw new Error(
      "The invite code was not accepted. Stop and tell the owner. Don't try other codes.",
    );
  }
  if (settled === "timeout") {
    throw new Error("Expected /inbox within 15 seconds, got no navigation.");
  }
}

function cookieProblem(
  cookies: Awaited<ReturnType<BrowserContext["cookies"]>>,
  secure: boolean,
): string | null {
  const name = secure ? "__Host-session" : "session";
  const session = cookies.find((cookie) => cookie.name === name);
  if (session === undefined) return `no ${name} cookie`;
  if (!session.httpOnly) return `${name} is not httpOnly`;
  if (session.path !== "/") return `${name} has path ${session.path}`;
  if (secure && !session.secure) return `${name} is not secure`;
  if (secure && cookies.some((cookie) => cookie.name === "session")) {
    return "a cookie named session is set";
  }
  return null;
}

async function stepCreateFirstAccount(journey: Journey): Promise<Session> {
  const session = await openSession(journey, {});
  await createAccount(journey, session, accountName(journey, "one"));
  const problem = cookieProblem(
    await session.context.cookies(),
    journey.options.baseUrl.startsWith("https://"),
  );
  if (problem !== null)
    throw new Error(`Expected the session cookie, got ${problem}.`);
  await expect(
    session.page.getByRole("heading", { name: "Your Inbox is clear" }),
  ).toBeVisible();
  return session;
}

const inboxRow = (page: Page): Locator =>
  page
    .getByRole("list", { name: "Inbox tasks" })
    .getByRole("listitem")
    .filter({
      has: page.getByRole("checkbox", { name: taskTitle, exact: true }),
    });

async function captureTask(page: Page, title: string): Promise<void> {
  await expect(page.locator(hydratedForm)).toHaveCount(1);
  await page.getByLabel("Capture a task").fill(title);
  await page.getByRole("button", { name: "Capture", exact: true }).click();
  const row = page
    .getByRole("list", { name: "Inbox tasks" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("checkbox", { name: title, exact: true }) });
  // "Captured just now" appears when the server has stored the task, so a reload can't lose it.
  await expect(row).toContainText("Captured just now");
}

const utcDay = (): string => new Date().toISOString().slice(0, 10);

async function stepCaptureAndComplete(page: Page): Promise<string> {
  await captureTask(page, taskTitle);
  await page.reload();
  await expect(page.locator(hydratedForm)).toHaveCount(1);
  const row = inboxRow(page);
  await expect(row).toHaveCount(1);
  const before = utcDay();
  await row.locator("label").click();
  await expect(page.getByRole("status")).toHaveText(
    `“${taskTitle}” moved to Done.`,
  );
  await page
    .getByRole("navigation", { name: "Show tasks" })
    .getByRole("link", { name: "Done" })
    .click();
  await page.waitForURL((url) => url.pathname === "/inbox/done");
  const heading = before === utcDay() ? "Today" : "Yesterday";
  await expect(
    page.getByRole("heading", { level: 2, name: heading }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: heading })
      .getByRole("listitem")
      .filter({ hasText: taskTitle }),
  ).toHaveCount(1);
  return heading;
}

async function signInWithPasskey(page: Page): Promise<void> {
  const button = page.getByRole("button", { name: /^Sign in with a passkey$/ });
  await expect(button).toBeEnabled();
  await button.click();
  await page.waitForURL(isInbox, { timeout: 30_000 });
}

/** The account menu's native sign-out form, then the sign-in page it redirects to. */
async function signOutThroughMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Account menu for / }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(
    (url) =>
      url.pathname === "/sign-in" &&
      url.searchParams.get("notice") === "signed-out",
  );
}

async function stepSignOutAndIn(page: Page): Promise<void> {
  await signOutThroughMenu(page);
  await signInWithPasskey(page);
  await expect(page.locator(hydratedForm)).toHaveCount(1);
}

const passkeyRows = (page: Page): Locator =>
  page.getByRole("list", { name: "Your passkeys" }).getByRole("listitem");

const removeButtons = (page: Page): Locator =>
  page.getByRole("button", { name: /^Remove passkey / });

/** Removes the credential authenticator A holds, the fallback K settled for `InvalidStateError`. */
async function clearFirstCredential(session: Session): Promise<void> {
  const { credentials } = await session.cdp.send("WebAuthn.getCredentials", {
    authenticatorId: session.authenticatorId,
  });
  for (const credential of credentials) {
    await session.cdp.send("WebAuthn.removeCredential", {
      authenticatorId: session.authenticatorId,
      credentialId: credential.credentialId,
    });
  }
}

async function addSecondPasskey(
  journey: Journey,
  session: Session,
): Promise<string> {
  const { page, cdp } = session;
  await page.goto("/profile");
  const add = page.getByRole("button", { name: "Add a passkey" });
  await expect(add).toBeEnabled();
  const { authenticatorId } = await cdp.send(
    "WebAuthn.addVirtualAuthenticator",
    { options: authenticatorOptions("usb") },
  );
  await cdp.send("WebAuthn.setAutomaticPresenceSimulation", {
    authenticatorId: session.authenticatorId,
    enabled: false,
  });
  await add.click();
  const status = page.getByRole("status").filter({ hasText: "Passkey added." });
  const refused = page.getByText(alreadyHereText);
  const first = await Promise.any([
    status.waitFor().then(() => "added" as const),
    refused.waitFor().then(() => "refused" as const),
  ]);
  if (first === "refused") {
    journey.findings.push(
      "Adding a second passkey showed the already-has-one message, so the first authenticator's credential was removed and the button pressed again.",
    );
    await clearFirstCredential(session);
    await add.click();
  }
  await expect(status).toHaveText("Passkey added.");
  return authenticatorId;
}

async function stepSecondPasskey(
  journey: Journey,
  session: Session,
): Promise<void> {
  const { page, cdp } = session;
  const secondId = await addSecondPasskey(journey, session);
  await expect(passkeyRows(page)).toHaveCount(2);
  const buttons = removeButtons(page);
  await expect(buttons).toHaveCount(2);
  for (const index of [0, 1]) {
    await expect(buttons.nth(index)).toHaveAccessibleName(/^Remove passkey \S/);
  }
  await buttons.first().click();
  await expect(page.getByRole("status")).toHaveText(/^Removed passkey “.+”\.$/);
  await expect(passkeyRows(page)).toHaveCount(1);
  await signOutThroughMenu(page);
  await cdp.send("WebAuthn.setAutomaticPresenceSimulation", {
    authenticatorId: secondId,
    enabled: true,
  });
  await signInWithPasskey(page);
}

async function stepSecondAccount(journey: Journey): Promise<Session> {
  await sleep(journey.options.secondAccountDelayMilliseconds);
  const session = await openSession(journey, { forcedColors: "active" });
  await createAccount(journey, session, accountName(journey, "two"));
  const { page } = session;
  await expect(
    page.getByRole("heading", { name: "Your Inbox is clear" }),
  ).toBeVisible();
  await page.goto("/inbox/done");
  await expect(
    page.getByRole("heading", { name: "Nothing done yet" }),
  ).toBeVisible();
  await expect(page.getByText(taskTitle)).toHaveCount(0);
  await page.goto("/inbox");
  await expect(page.getByText(taskTitle)).toHaveCount(0);
  return session;
}

/** A local server has no `cf-ray`; only an `https://` host has to send one. */
function stepRayHeader(journey: Journey, session: Session): string {
  const record = session.signUpFinish;
  if (!journey.options.baseUrl.startsWith("https://")) {
    return record?.status === 200 ? "none (not a deployed host)" : "";
  }
  if (record?.status !== 200 || record.cfRay === "") {
    throw new Error(
      `expected a 200 with a cf-ray header, got ${
        record === null
          ? "no finish response"
          : `status ${String(record.status)} and cf-ray "${record.cfRay}"`
      }`,
    );
  }
  return record.cfRay;
}

async function stepForcedColours(
  journey: Journey,
  session: Session,
): Promise<string> {
  const { page } = session;
  await page.goto("/inbox");
  await captureTask(page, "Forced colours check");
  await page.keyboard.press("Tab");
  const directory = journey.options.screenshotDirectory;
  if (directory === null) return "forced colours: no screenshot requested";
  await mkdir(directory, { recursive: true });
  const path = resolve(
    directory,
    `forced-colours-inbox-run-${String(journey.options.run)}.png`,
  );
  await page.screenshot({ path, fullPage: true });
  return `forced colours screenshot ${path}`;
}

type Step = { number: number; label: string; run: () => Promise<string> };

/** Where the last page was and what its main region said, for a failure. Field values aren't text. */
async function describePage(
  page: Page | undefined,
  secret: string,
): Promise<string> {
  if (page === undefined) return "PAGE none";
  try {
    const text = await page.locator("main").innerText({ timeout: 3000 });
    const clipped = redactAndClip(text.replaceAll(/\s+/g, " "), secret, 500);
    return `PAGE ${new URL(page.url()).pathname}: ${clipped}`;
  } catch {
    return `PAGE ${new URL(page.url()).pathname}: no main region`;
  }
}

async function runStep(journey: Journey, step: Step): Promise<void> {
  try {
    const detail = await step.run();
    const words = [String(step.number), step.label, detail];
    journey.options.emit(
      `PASS ${words.filter((word) => word !== "").join(" ")}`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const { inviteCode } = journey.options;
    const words = [String(step.number), step.label];
    journey.options.emit(
      `FAIL ${words.filter((word) => word !== "").join(" ")}: ${redactAndClip(message, inviteCode, 800)}`,
    );
    journey.options.emit(await describePage(journey.pages.at(-1), inviteCode));
    throw error;
  }
}

function stepsFor(journey: Journey): Step[] {
  let one: Session | undefined;
  let two: Session | undefined;
  const first = (): Session => {
    if (one === undefined) throw new Error("Step 1 didn't run.");
    return one;
  };
  const second = (): Session => {
    if (two === undefined) throw new Error("Step 5 didn't run.");
    return two;
  };
  return [
    {
      number: 1,
      label: "first account created, signed in at the Inbox",
      run: async () => {
        one = await stepCreateFirstAccount(journey);
        return "";
      },
    },
    {
      number: 2,
      label: "captured, reloaded and completed",
      run: async () => `under ${await stepCaptureAndComplete(first().page)}`,
    },
    {
      number: 3,
      label: "signed out and back in",
      run: async () => {
        await stepSignOutAndIn(first().page);
        return "";
      },
    },
    {
      number: 4,
      label: "second passkey added, first removed, signed in with it",
      run: async () => {
        await stepSecondPasskey(journey, first());
        return "";
      },
    },
    {
      number: 5,
      label: "second account sees an empty Inbox and Done",
      run: async () => {
        two = await stepSecondAccount(journey);
        return "";
      },
    },
    {
      number: 6,
      label: "cf-ray",
      run: () => Promise.resolve(stepRayHeader(journey, second())),
    },
    {
      number: 7,
      label: "",
      run: () => stepForcedColours(journey, second()),
    },
  ];
}

function reportAccounts(journey: Journey): void {
  const { emit } = journey.options;
  for (const account of journey.accounts) {
    emit(`ACCOUNT ${account.name}: ${account.outcome}`);
  }
  const count = (outcome: AccountOutcome): number =>
    journey.accounts.filter((account) => account.outcome === outcome).length;
  emit(
    `ACCOUNTS confirmed ${String(count("created"))}, possible ${String(count("possibly created"))}`,
  );
  for (const finding of journey.findings) emit(`FINDING ${finding}`);
}

function assertOutsideRepository(directory: string | null): void {
  if (directory === null) return;
  const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const path = relative(repository, resolve(directory));
  if (!path.startsWith("..") && !path.startsWith("/")) {
    throw new Error(
      "--screenshots must name a directory outside the repository.",
    );
  }
}

/** Runs the seven steps. Returns 0 when all pass and 1 at the first failure. */
export async function runJourney(options: JourneyOptions): Promise<0 | 1> {
  assertOutsideRepository(options.screenshotDirectory);
  const emit = (line: string): void => {
    options.emit(redact(line, options.inviteCode));
  };
  const guarded = { ...options, emit };
  const started = Date.now();
  emit(`START ${new Date(started).toISOString()} ${String(started)}`);
  const browser = await chromium.launch();
  const journey: Journey = {
    options: guarded,
    browser,
    pages: [],
    accounts: [],
    findings: [],
  };
  try {
    for (const step of stepsFor(journey)) await runStep(journey, step);
    return 0;
  } catch {
    return 1;
  } finally {
    reportAccounts(journey);
    await browser.close();
  }
}

function readOption(argv: string[], name: string): string | null {
  const index = argv.indexOf(name);
  return index === -1 ? null : (argv[index + 1] ?? null);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  let credentials: ReturnType<typeof readProductionArguments>;
  try {
    credentials = readProductionArguments(argv, process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : usage);
    process.exitCode = 2;
    return;
  }
  const runText = readOption(argv, "--run") ?? "1";
  const run = Number(runText);
  if (!Number.isInteger(run) || run < 1) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  try {
    process.exitCode = await runJourney({
      ...credentials,
      screenshotDirectory: readOption(argv, "--screenshots"),
      run,
      emit: (line) => {
        console.log(line);
      },
      secondAccountDelayMilliseconds: 61_000,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(redact(message, credentials.inviteCode));
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
