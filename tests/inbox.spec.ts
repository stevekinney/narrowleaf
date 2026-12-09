import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { uniqueDevName } from "./support/development-user.ts";
import { shiftTabTo, startAtTop, tabTo } from "./support/keyboard.ts";
import { signal } from "./support/held-navigation.ts";
import { seedInbox } from "./support/seed.ts";
import { signInAs } from "./support/sign-in.ts";

const firstTitle = "Call the bank about the duplicate charge";

function taskList(page: Page): Locator {
  return page.getByRole("list", { name: "Inbox tasks" });
}

function olderTasksLink(page: Page): Locator {
  return page.getByRole("link", { name: "Older tasks" });
}

function accountTrigger(page: Page): Locator {
  return page.getByRole("button", { name: /^Account menu for / });
}

function listsNavigation(page: Page): Locator {
  return page.getByRole("navigation", { name: "Lists" });
}

function showTasksNavigation(page: Page): Locator {
  return page.getByRole("navigation", { name: "Show tasks" });
}

/** React puts its bookkeeping on a DOM node when it hydrates it. */
async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const main = document.querySelector("main");
    return (
      main !== null &&
      Object.keys(main).some((key) => key.startsWith("__reactProps"))
    );
  });
}

async function openInbox(page: Page, path = "/inbox"): Promise<void> {
  await page.goto(path);
  await waitForHydration(page);
}

async function signInSeeded(page: Page, testInfo: TestInfo): Promise<string> {
  const name = uniqueDevName(testInfo);
  await signInAs(page, name);
  await seedInbox(page);
  return name;
}

async function box(locator: Locator) {
  const result = await locator.boundingBox();
  if (result === null) throw new Error("The element has no box.");
  return result;
}

function fitsWidth(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );
}

test("the first page lists the newest 20 tasks", async ({ page }, testInfo) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  await signInSeeded(page, testInfo);
  await openInbox(page);

  await expect(page).toHaveTitle("Inbox · Narrowleaf");
  await expect(page.locator("h1")).toHaveText("Inbox");
  const inboxLink = listsNavigation(page).getByRole("link", {
    name: /^Inbox/,
  });
  await expect(inboxLink).toHaveAttribute("aria-current", "page");
  await expect(inboxLink).toHaveAccessibleName(/, 25 tasks$/);

  await expect(taskList(page).getByRole("listitem")).toHaveCount(20);
  const first = taskList(page).getByRole("checkbox").first();
  await expect(first).toHaveAccessibleName(new RegExp(`^${firstTitle}`));
  await expect(first).not.toHaveAccessibleName(/Captured/);
  await expect(first).toHaveAccessibleDescription(/^Captured /);

  await expect(page.getByText("Newest 20 of 25")).toBeVisible();
  await expect(olderTasksLink(page)).toBeVisible();
  expect(problems).toEqual([]);
});

test("Older tasks and Newest page through the list", async ({
  page,
}, testInfo) => {
  await signInSeeded(page, testInfo);
  await openInbox(page);

  const link = olderTasksLink(page);
  // `inline-flex` on a flex item computes to `flex` (CSS blockifies flex items).
  expect(
    await link.evaluate((element) => getComputedStyle(element).display),
  ).toMatch(/^(inline-)?flex$/);
  expect(
    await link.evaluate((element) => getComputedStyle(element).columnGap),
  ).toBe("8px");

  await link.click();
  await expect(page).toHaveURL(/\?cursor=/);
  await expect(taskList(page).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByText("Older tasks · 25 in all")).toBeVisible();
  await expect(page.getByRole("link", { name: "Newest" })).toBeVisible();
  await expect(olderTasksLink(page)).toHaveCount(0);

  await page.getByRole("link", { name: "Newest" }).click();
  await expect(page).toHaveURL((url) => url.pathname + url.search === "/inbox");
  await expect(taskList(page).getByRole("listitem")).toHaveCount(20);

  await page.goto("/inbox?cursor=garbage");
  await expect(taskList(page).getByRole("listitem")).toHaveCount(20);
  await expect(page.getByText("Newest 20 of 25")).toBeVisible();
});

test("a person with no tasks sees the empty state", async ({
  page,
}, testInfo) => {
  await signInAs(page, uniqueDevName(testInfo));
  await openInbox(page);
  await expect(
    page.getByRole("heading", { level: 2, name: "Your Inbox is clear" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Capture anything that has your attention. Deciding what it means can wait.",
    ),
  ).toBeVisible();
  await expect(taskList(page)).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);
  await expect(page.getByText("to mark it done")).toHaveCount(0);
  await expect(
    listsNavigation(page).getByRole("link", { name: /^Inbox/ }),
  ).toHaveAccessibleName(/, 0 tasks$/);
});

test.describe("widths", () => {
  const sizes = [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ];

  for (const size of sizes) {
    test(`${String(size.width)} px wide fits, with the layout the boards draw`, async ({
      page,
    }, testInfo) => {
      await signInSeeded(page, testInfo);
      await page.setViewportSize(size);
      await openInbox(page);
      expect(await fitsWidth(page)).toBe(true);

      const tapCopy = page.getByText("Tap a task's box to mark it done.");
      const checkCopy = page.getByText("Check a task to mark it done.");
      const showTasks = await box(showTasksNavigation(page));
      if (size.width < 768) {
        const trigger = await box(accountTrigger(page));
        const lists = await box(listsNavigation(page));
        expect(lists.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
        const main = await box(page.locator("main"));
        expect(Math.abs(showTasks.width - (main.width - 32))).toBeLessThan(0.5);
        await expect(tapCopy).toBeVisible();
        await expect(checkCopy).toBeHidden();
      } else {
        const heading = await box(page.locator("h1"));
        expect(showTasks.x).toBeGreaterThan(heading.x + heading.width);
        const centres = [heading, showTasks].map(
          (item) => item.y + item.height / 2,
        );
        expect(Math.abs((centres[0] ?? 0) - (centres[1] ?? 0))).toBeLessThan(
          40,
        );
        await expect(tapCopy).toBeHidden();
        await expect(checkCopy).toBeVisible();
      }
    });
  }
});

test("a row is a 44 px tap target, to its far edge", async ({
  page,
}, testInfo) => {
  await signInSeeded(page, testInfo);
  await page.setViewportSize({ width: 390, height: 844 });
  await openInbox(page);
  const row = taskList(page).getByRole("listitem").first();
  const { width, height } = await box(row);
  expect(height).toBeGreaterThanOrEqual(44);
  // The tap saves the task, and the row leaves once the save finishes, so `.first()` would move
  // on to the next, unchecked row. Hold the save while the box is checked.
  const release = signal();
  await page.route("**/inbox.data*", async (route) => {
    if (route.request().method() === "POST") await release.promise;
    await route.continue();
  });
  await row.click({ position: { x: width - 3, y: height / 2 } });
  await expect(taskList(page).getByRole("checkbox").first()).toBeChecked();
  release.resolve();
  await expect(page.getByText("Newest 20 of 24")).toBeVisible();
});

test.describe("the slow state", () => {
  test("a navigation over 300 ms marks the list busy until the page arrives", async ({
    page,
  }, testInfo) => {
    await signInSeeded(page, testInfo);
    await openInbox(page);
    await page.route("**/*.data*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    await olderTasksLink(page).click();
    const list = taskList(page);
    await expect(list).toHaveAttribute("aria-busy", "true");
    await expect(list).toHaveCSS("opacity", "0.6");
    await expect(page).toHaveURL(/\?cursor=/);
    await expect(list.getByRole("listitem")).toHaveCount(5);
    await expect(list).not.toHaveAttribute("aria-busy");
  });

  test("a navigation under 300 ms never shows it", async ({
    page,
  }, testInfo) => {
    await signInSeeded(page, testInfo);
    await openInbox(page);
    // The page's timers are the test's to move, so how long the server takes can't decide it: a
    // busy machine makes a real 100 ms navigation last past 300 ms. The navigation is held until
    // the test says so, and only the page's clock says how long it has taken.
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 60_000));
    const held = signal();
    const release = signal();
    await page.route("**/*.data*", async (route) => {
      held.resolve();
      await release.promise;
      await route.continue();
    });
    await page.evaluate(() => {
      // Note every delay a timer is started with, so the test can tell when the navigation's
      // timer exists before it moves the clock.
      const delays: number[] = [];
      Reflect.set(window, "timerDelays", delays);
      const original: unknown = Reflect.get(window, "setTimeout");
      if (typeof original !== "function") throw new Error("No setTimeout.");
      Reflect.set(window, "setTimeout", (...parts: unknown[]): unknown => {
        const delay = parts[1];
        if (typeof delay === "number") delays.push(delay);
        const started: unknown = Reflect.apply(original, window, parts);
        return started;
      });
      const seen: string[] = [];
      Reflect.set(window, "busyTargets", seen);
      new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          const target = mutation.target;
          if (
            target instanceof Element &&
            target.getAttribute("aria-busy") === "true"
          ) {
            seen.push(target.tagName);
          }
        }
      }).observe(document, {
        attributes: true,
        subtree: true,
        attributeFilter: ["aria-busy"],
      });
    });
    const busyTargets = () =>
      page.evaluate(async () => {
        // Let React render what the moved clock just asked for: its scheduler runs on messages,
        // which the page clock doesn't fake, so two round trips come after its work.
        for (let turn = 0; turn < 2; turn += 1) {
          await new Promise<void>((resolve) => {
            const channel = new MessageChannel();
            channel.port1.onmessage = () => {
              resolve();
            };
            channel.port2.postMessage(null);
          });
        }
        const targets: unknown = Reflect.get(window, "busyTargets");
        return Array.isArray(targets) ? targets.map(String) : ["no observer"];
      });
    await olderTasksLink(page).click();
    await held.promise;
    await page.waitForFunction(() => {
      const delays: unknown = Reflect.get(window, "timerDelays");
      return (
        Array.isArray(delays) &&
        delays.some((delay) => typeof delay === "number" && delay >= 100)
      );
    });
    // The navigation is in flight; 200 ms of the page's time is under the 300 ms threshold.
    await page.clock.runFor(200);
    expect(await busyTargets()).toEqual([]);
    release.resolve();
    await expect(taskList(page).getByRole("listitem")).toHaveCount(5);
    await page.clock.runFor(1000);
    expect(await busyTargets()).toEqual([]);
  });
});

test.describe("the account menu", () => {
  test("opens from the keyboard, moves with the arrows and closes with Escape", async ({
    page,
  }, testInfo) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    page.on("pageerror", (error) => {
      problems.push(error.message);
    });
    const name = await signInSeeded(page, testInfo);
    await openInbox(page);
    const trigger = page.getByRole("button", {
      name: `Account menu for ${name}`,
    });
    // The initial is generated content, so check that it still draws.
    const initial = await trigger
      .locator("[data-initial]")
      .evaluate((element) => getComputedStyle(element, "::before").content);
    expect(initial).toBe(`"${name.slice(0, 1).toUpperCase()}"`);
    await startAtTop(page);
    await tabTo(page, trigger);
    await page.keyboard.press("Enter");

    await expect(page.getByText(`Signed in as ${name}`)).toBeVisible();
    const group = page.getByRole("group", { name: `Signed in as ${name}` });
    await expect(group.getByRole("menuitem")).toHaveCount(2);
    const profile = page.getByRole("menuitem", { name: "Profile" });
    const signOut = page.getByRole("menuitem", { name: "Sign out" });
    await expect(profile).toHaveAttribute("href", "/profile");
    await expect(profile).toBeFocused();

    await page.keyboard.press("ArrowDown");
    await expect(signOut).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(profile).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test("Profile opens from the keyboard", async ({ page }, testInfo) => {
    await signInSeeded(page, testInfo);
    await openInbox(page);
    await startAtTop(page);
    await tabTo(page, accountTrigger(page));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Profile" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.waitForURL("**/profile");
  });

  test("Sign out works from the keyboard", async ({ page }, testInfo) => {
    await signInSeeded(page, testInfo);
    await openInbox(page);
    await startAtTop(page);
    await tabTo(page, accountTrigger(page));
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await expect(
      page.getByRole("menuitem", { name: "Sign out" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await page.waitForURL(
      (url) => url.pathname + url.search === "/sign-in?notice=signed-out",
    );
  });

  test("a long name is cut with an ellipsis inside the menu", async ({
    page,
  }, testInfo) => {
    const name = `${uniqueDevName(testInfo)}-${"Bartholomew".repeat(4)}`;
    await signInAs(page, name);
    await openInbox(page);
    await accountTrigger(page).click();
    const label = page.locator('[data-slot="dropdown-menu-label"]');
    await expect(label).toContainText(name);
    const cut = await label.evaluate((element) => ({
      ellipsis: getComputedStyle(element).textOverflow,
      overflowing: element.scrollWidth > element.clientWidth,
    }));
    expect(cut).toEqual({ ellipsis: "ellipsis", overflowing: true });
    const menu = await box(page.getByRole("menu"));
    const text = await box(label);
    expect(text.x + text.width).toBeLessThanOrEqual(menu.x + menu.width);
  });

  test("Sign out takes a click anywhere on its row", async ({
    page,
  }, testInfo) => {
    await signInSeeded(page, testInfo);
    await openInbox(page);
    await accountTrigger(page).click();
    const signOut = page.getByRole("menuitem", { name: "Sign out" });
    const profile = page.getByRole("menuitem", { name: "Profile" });
    // The menu eases in by scaling, so wait for both rows to settle at the same width.
    await expect
      .poll(async () =>
        Math.abs((await box(signOut)).width - (await box(profile)).width),
      )
      .toBeLessThan(1);
    const { width, height } = await box(signOut);
    await signOut.click({ position: { x: width - 3, y: height / 2 } });
    await page.waitForURL(
      (url) => url.pathname + url.search === "/sign-in?notice=signed-out",
    );
  });

  test("Sign out ends the session", async ({ page }, testInfo) => {
    await signInSeeded(page, testInfo);
    await openInbox(page);
    await accountTrigger(page).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.waitForURL(
      (url) => url.pathname + url.search === "/sign-in?notice=signed-out",
    );
    await page.goto("/inbox");
    await page.waitForURL(
      (url) => url.pathname + url.search === "/sign-in?return=%2Finbox",
    );
  });
});

test("the capture field has focus when the Inbox loads, except on a touch screen", async ({
  page,
}, testInfo) => {
  await signInSeeded(page, testInfo);
  await openInbox(page);
  const field = page.getByRole("textbox", { name: "Capture a task" });
  // A phone keeps its keyboard closed until the person taps the field.
  if (testInfo.project.name === "phone") {
    await expect(field).not.toBeFocused();
  } else {
    await expect(field).toBeFocused();
  }
});

test("the keyboard starts at the skip link and reaches the list and its paging", async ({
  page,
}, testInfo) => {
  await signInSeeded(page, testInfo);
  await openInbox(page);
  const skipLink = page.getByRole("link", { name: "Skip to your tasks" });
  const field = page.getByRole("textbox", { name: "Capture a task" });
  if (testInfo.project.name === "phone") {
    // Nothing has focus on a phone, so the first Tab starts the page.
    await expect(field).not.toBeFocused();
    await page.keyboard.press("Tab");
  } else {
    // The capture field takes focus on load, and the skip link is a few stops above it.
    await expect(field).toBeFocused();
    await shiftTabTo(page, skipLink);
  }
  await expect(skipLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  await tabTo(page, taskList(page).getByRole("checkbox").first());
  // A full page has 20 rows with a box and a Clarify link each: exactly 40 stops, so leave room.
  await tabTo(page, olderTasksLink(page), 60);
});

test("without JavaScript the list pages and the menu stays shut", async ({
  page,
  browser,
}, testInfo) => {
  await signInSeeded(page, testInfo);
  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
    baseURL: testInfo.project.use.baseURL ?? "",
  });
  const plain = await context.newPage();
  await plain.goto("/inbox");
  await expect(taskList(plain).getByRole("listitem")).toHaveCount(20);
  await olderTasksLink(plain).click();
  await expect(taskList(plain).getByRole("listitem")).toHaveCount(5);
  await expect(accountTrigger(plain)).toBeVisible();
  await accountTrigger(plain).click();
  await expect(plain.getByRole("menu")).toHaveCount(0);
  await context.close();
});

test("the pages are accessible", async ({ page }, testInfo) => {
  await signInSeeded(page, testInfo);
  await openInbox(page);
  await expectNoSeriousViolations(page);
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("main")).toHaveCount(1);

  await accountTrigger(page).click();
  await expect(page.getByRole("menuitem", { name: "Profile" })).toBeVisible();
  await expectNoSeriousViolations(page);
  await page.keyboard.press("Escape");

  await olderTasksLink(page).click();
  await expect(page).toHaveURL(/\?cursor=/);
  await expectNoSeriousViolations(page);
});

test("the empty state is accessible", async ({ page }, testInfo) => {
  await signInAs(page, uniqueDevName(testInfo));
  await openInbox(page);
  await expect(page.getByText("Your Inbox is clear")).toBeVisible();
  await expectNoSeriousViolations(page);
});
