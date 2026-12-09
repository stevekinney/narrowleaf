import { expect, type Locator, type Page } from "@playwright/test";
import { seedInbox } from "./seed.ts";
import { signInAs } from "./sign-in.ts";
import type { Person } from "./two-people.ts";

const hydratedForm = 'form[data-slot="capture-form"][data-hydrated="true"]';

export function field(page: Page): Locator {
  return page.getByLabel("Capture a task");
}

export function rows(page: Page): Locator {
  return page.getByRole("list", { name: "Inbox tasks" }).getByRole("listitem");
}

export function rowsWith(page: Page, text: string): Locator {
  return rows(page).filter({ hasText: text });
}

export function inboxBadge(page: Page): Locator {
  return page.getByRole("link", { name: /^Inbox/ });
}

/** What a page's update socket has been sent, and the page's side of the socket for dropping it. */
export type SocketWatch = {
  /** The frames the page's newest update socket received, as sent. Each connection starts with the version. */
  readonly frames: string[];
  /** Every connection the page made to `/inbox/updates`, with its frames. A development build mounts twice. */
  sockets: string[][];
  /** The `live-refresh=1` reads the page has made. */
  reads: string[];
};

/**
 * Starts recording before the page loads, and keeps the page's update sockets where a test can
 * reach them: `drop` closes the current one the way a dropped connection would, and `refuse` makes
 * every later attempt fail until `allow`.
 */
export async function watchUpdateSocket(page: Page): Promise<SocketWatch> {
  await page.addInitScript(() => {
    const Native = window.WebSocket;
    const control = { sockets: [] as WebSocket[], refuse: false };
    Object.assign(window, { updateSockets: control });
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        const watched = String(url).endsWith("/inbox/updates");
        super(watched && control.refuse ? "ws://127.0.0.1:1/" : url, protocols);
        if (watched) control.sockets.push(this);
      }
    };
  });
  const watch: SocketWatch = {
    get frames() {
      return this.sockets.at(-1) ?? [];
    },
    sockets: [],
    reads: [],
  };
  page.on("websocket", (socket) => {
    if (!socket.url().endsWith("/inbox/updates")) return;
    const frames: string[] = [];
    watch.sockets.push(frames);
    socket.on("framereceived", (frame) => {
      frames.push(String(frame.payload));
    });
  });
  page.on("request", (request) => {
    if (request.url().includes("live-refresh=1"))
      watch.reads.push(request.url());
  });
  return watch;
}

type Control = { sockets: WebSocket[]; refuse: boolean };

export function dropSocket(page: Page, options: { refuse: boolean }) {
  return page.evaluate((refuse) => {
    const control = Reflect.get(window, "updateSockets") as Control;
    control.refuse = refuse;
    control.sockets.at(-1)?.close();
  }, options.refuse);
}

export function allowSockets(page: Page) {
  return page.evaluate(() => {
    (Reflect.get(window, "updateSockets") as Control).refuse = false;
  });
}

/** Signs in as a new person and opens the Inbox once its form has hydrated and its socket is open. */
export async function openLiveInbox(
  person: Person,
  options: { seed?: boolean } = {},
): Promise<SocketWatch> {
  const watch = await watchUpdateSocket(person.page);
  await signInAs(person.page, person.name);
  if (options.seed === true) await seedInbox(person.page);
  await person.page.goto("/inbox");
  await expect(person.page.locator(hydratedForm)).toHaveCount(1);
  // The first frame on every connection is the current version.
  await expect.poll(() => watch.frames.length).toBeGreaterThan(0);
  if (options.seed === true) {
    // A page that rendered a write behind the object's version (the seed's own) reads once as it
    // connects. That catch-up isn't what the specs count, so let it finish and start from zero.
    await person.page.waitForTimeout(800);
    watch.reads.length = 0;
  }
  return watch;
}

/** Marks the page, so a test can tell a reload or navigation from a refresh in place. */
export async function markPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.assign(window, { notReloaded: true });
  });
}

export async function expectNotReloaded(page: Page): Promise<void> {
  const marker = await page.evaluate((): unknown =>
    Reflect.get(window, "notReloaded"),
  );
  expect(marker).toBe(true);
}

export function selectionOf(
  page: Page,
): Promise<[number | null, number | null]> {
  return field(page).evaluate((element) => {
    if (!(element instanceof HTMLInputElement)) return [null, null];
    return [element.selectionStart, element.selectionEnd];
  });
}

export function parseVersion(frame: string | undefined): number {
  const parsed: unknown = JSON.parse(frame ?? "null");
  const version: unknown =
    typeof parsed === "object" && parsed !== null
      ? Reflect.get(parsed, "version")
      : undefined;
  if (typeof version !== "number") {
    throw new Error(`Not a version: ${frame ?? "no frame"}`);
  }
  return version;
}
