import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
} from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { uniqueDevName } from "./support/development-user.ts";
import { tabTo } from "./support/keyboard.ts";
import { seedInbox } from "./support/seed.ts";
import { signInAs } from "./support/sign-in.ts";

const failedText = "Couldn't save that. Your text is still here, so try again.";
const tooLongText =
  "Keep it under 500 characters. You can add detail when you clarify it.";
const emptyText = "Enter something to capture.";
const hydratedForm = 'form[data-slot="capture-form"][data-hydrated="true"]';
const capturePattern = "**/inbox.data*";

function field(page: Page): Locator {
  return page.getByLabel("Capture a task");
}

function captureButton(page: Page): Locator {
  return page.locator('form[data-slot="capture-form"]').getByRole("button");
}

function rows(page: Page): Locator {
  return page.getByRole("list", { name: "Inbox tasks" }).getByRole("listitem");
}

function errorText(page: Page): Locator {
  return page.locator("#capture-error");
}

function counter(page: Page): Locator {
  return page.getByText(/^\d+ \/ 500$/);
}

function statusRegion(page: Page): Locator {
  return page.getByRole("status");
}

function colorOf(locator: Locator): Promise<string> {
  return locator.evaluate((element) => getComputedStyle(element).color);
}

/** Signs in as a new person and opens the Inbox once the capture form has hydrated. */
async function openInbox(
  page: Page,
  testInfo: TestInfo,
  options: { seed?: boolean } = {},
): Promise<void> {
  await signInAs(page, uniqueDevName(testInfo));
  if (options.seed === true) await seedInbox(page);
  await page.goto("/inbox");
  await expect(page.locator(hydratedForm)).toHaveCount(1);
}

async function capture(page: Page, title: string): Promise<void> {
  await field(page).fill(title);
  await field(page).press("Enter");
}

/** Sends every capture `POST` through `handle`, and everything else on to the server. */
async function interceptCapture(
  page: Page,
  handle: (route: Route, attempt: number) => Promise<void>,
): Promise<void> {
  let attempt = 0;
  await page.route(capturePattern, async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    attempt += 1;
    await handle(route, attempt);
  });
}

function failWith(status: number | "abort") {
  return async (route: Route): Promise<void> => {
    if (status === "abort") await route.abort();
    else await route.fulfill({ status });
  };
}

function submittedId(route: Route): string | null {
  return new URLSearchParams(route.request().postData() ?? "").get("id");
}

function countCapturePosts(page: Page): () => number {
  let count = 0;
  page.on("request", (request) => {
    if (request.method() === "POST") count += 1;
  });
  return () => count;
}

async function withoutJavaScript(
  page: Page,
  browser: Browser,
  testInfo: TestInfo,
): Promise<Page> {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
    baseURL: testInfo.project.use.baseURL ?? "",
  });
  return context.newPage();
}

test("capturing with Enter puts the task first, announces it and survives a reload", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await expect(page.getByText("Your Inbox is clear")).toBeVisible();
  await capture(page, "Organize a meetup");

  const first = rows(page).first();
  await expect(first.getByText("Organize a meetup")).toBeVisible();
  await expect(first).toContainText("Captured just now");
  await expect(
    page
      .getByRole("navigation", { name: "Lists" })
      .getByRole("link", { name: /^Inbox/ }),
  ).toHaveAccessibleName(/, 1 task$/);
  await expect(statusRegion(page)).toHaveText("Captured “Organize a meetup”.");
  await expect(field(page)).toHaveValue("");
  await expect(field(page)).toBeFocused();
  await expect(page.getByText("Your Inbox is clear")).toHaveCount(0);

  await page.reload();
  await expect(rows(page).first().getByText("Organize a meetup")).toBeVisible();
});

test("the form is marked hydrated only after the scripts run", async ({
  page,
  browser,
}, testInfo) => {
  await openInbox(page, testInfo);
  await expect(page.locator('form[data-slot="capture-form"]')).toHaveCount(1);
  await expect(page.locator("form[data-hydrated]")).toHaveCount(1);
  await expect(page.locator("form[data-slot]")).toHaveCount(1);

  const html = await (await page.request.get("/inbox")).text();
  const tag = /<form[^>]*data-slot="capture-form"[^>]*>/.exec(html);
  expect(tag).not.toBeNull();
  expect(tag?.[0]).not.toContain("data-hydrated");

  const plain = await withoutJavaScript(page, browser, testInfo);
  await plain.goto("/inbox");
  await expect(plain.locator('form[data-slot="capture-form"]')).toHaveCount(1);
  await expect(plain.locator("form[data-hydrated]")).toHaveCount(0);
  await plain.context().close();
});

test("a held capture shows the pending row and holds the page still until it settles", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await interceptCapture(page, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await capture(page, "Get quotes for the roof");

  await expect(field(page)).toHaveValue("");
  await expect(field(page)).toBeFocused();
  await expect(captureButton(page)).toHaveAccessibleName("Capturing…");
  await expect(captureButton(page)).toBeDisabled();
  await expect(rows(page).first().locator("label")).toHaveText(
    "Get quotes for the roof",
  );
  await expect(rows(page).first()).toContainText("Saving…");
  await expect(
    page.locator('input[type="checkbox"]:not(:disabled)'),
  ).toHaveCount(0);
  await expect(page.getByText("Your Inbox is clear")).toHaveCount(0);

  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Captured just now");
  await expect(page.locator('input[type="checkbox"]:disabled')).toHaveCount(0);

  await capture(page, "Second task");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText("Saving…");
  await expect(
    page.locator('input[type="checkbox"]:not(:disabled)'),
  ).toHaveCount(0);
  const border = await rows(page)
    .nth(1)
    .evaluate((element) => getComputedStyle(element).borderTopWidth);
  expect(border).toBe("1px");
  await expect(rows(page).first()).toContainText("Captured just now");
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('input[type="checkbox"]:disabled')).toHaveCount(0);
});

test("the row never shows twice while a capture settles", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await page.evaluate(() => {
    const main = document.querySelector("main");
    if (main === null) throw new Error("There is no main.");
    Reflect.set(window, "largestRowCount", 0);
    new MutationObserver(() => {
      const found = Array.from(main.querySelectorAll("li")).filter((item) =>
        item.textContent.includes("Organize a meetup"),
      ).length;
      const largest: unknown = Reflect.get(window, "largestRowCount");
      if (typeof largest === "number" && found > largest) {
        Reflect.set(window, "largestRowCount", found);
      }
    }).observe(main, { childList: true, subtree: true });
  });
  await capture(page, "Organize a meetup");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Captured just now");
  const largest = await page.evaluate(() => {
    const value: unknown = Reflect.get(window, "largestRowCount");
    return typeof value === "number" ? value : -1;
  });
  expect(largest).toBe(1);
});

test("over 500 characters shows the error, and the counter turns red only then", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo, { seed: true });
  const posts = countCapturePosts(page);
  const label = page.locator('[id^="task-meta-"]').first();
  const muted = await colorOf(label);

  await field(page).fill("a".repeat(501));
  await expect(errorText(page)).toHaveText(tooLongText);
  await expect(counter(page)).toHaveText("501 / 500");
  await expect(field(page)).toHaveAttribute("aria-invalid", "true");
  expect(await colorOf(counter(page))).not.toBe(muted);
  await captureButton(page).click();
  await expect(field(page)).toHaveValue("a".repeat(501));
  expect(posts()).toBe(0);
  await expect(rows(page)).toHaveCount(20);

  await field(page).fill("a".repeat(450));
  await expect(counter(page)).toHaveCount(0);
  await field(page).fill("a".repeat(451));
  await expect(counter(page)).toHaveText("451 / 500");
  expect(await colorOf(counter(page))).toBe(muted);
  await field(page).fill("a".repeat(500));
  await expect(errorText(page)).toHaveText("");
  expect(await colorOf(counter(page))).toBe(muted);

  await field(page).press("Enter");
  await expect(rows(page).first().locator("label")).toHaveText("a".repeat(500));
  await expect(
    page
      .getByRole("navigation", { name: "Lists" })
      .getByRole("link", { name: /^Inbox/ }),
  ).toHaveAccessibleName(/, 26 tasks$/);
});

test("titles count in graphemes and render with dir auto", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  const emoji = "👩‍💻";
  await capture(page, emoji.repeat(500));
  // The pending row has the same title, so wait for the saved row's time label.
  await expect(rows(page).first()).toContainText("Captured just now");
  expect(await rows(page).first().locator("label").textContent()).toBe(
    emoji.repeat(500),
  );
  await expect(errorText(page)).toHaveText("");

  await field(page).fill(emoji.repeat(501));
  await expect(errorText(page)).toHaveText(tooLongText);
  await expect(counter(page)).toHaveText("501 / 500");

  await capture(page, "دفتر");
  await expect(rows(page).first()).toContainText("Captured just now");
  const title = rows(page).first().locator("label");
  await expect(title).toHaveText("دفتر");
  await expect(title).toHaveAttribute("dir", "auto");
});

test("only spaces is caught before anything is sent", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  const posts = countCapturePosts(page);
  await capture(page, "   ");

  await expect(errorText(page)).toHaveText(emptyText);
  await expect(field(page)).toHaveAttribute("aria-invalid", "true");
  await expect(statusRegion(page)).toHaveText(emptyText);
  await expect(field(page)).toBeFocused();
  expect(posts()).toBe(0);
  await expect(rows(page)).toHaveCount(0);

  await field(page).press("a");
  await expect(errorText(page)).toHaveText("");
  await expect(field(page)).toHaveAttribute("aria-invalid", "false");
});

test("a 500 keeps the person's text and the Inbox page", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await interceptCapture(page, failWith(500));
  await capture(page, "Renew passport");

  await expect(errorText(page)).toHaveText(failedText);
  await expect(rows(page)).toHaveCount(0);
  await expect(field(page)).toHaveValue("Renew passport");
  await expect(field(page)).toBeFocused();
  await expect(page.locator("h1")).toHaveText("Inbox");
  await expect(page.getByText("Your Inbox is clear")).toBeVisible();
  await expect(field(page)).toHaveAttribute("aria-invalid", "false");

  await page.unroute(capturePattern);
  await captureButton(page).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Renew passport");
});

for (const status of [403, 429, 503, "abort"] as const) {
  test(`a ${String(status)} also keeps the text and says the same thing`, async ({
    page,
  }, testInfo) => {
    await openInbox(page, testInfo);
    await interceptCapture(page, failWith(status));
    await capture(page, "Call the dentist");

    await expect(errorText(page)).toHaveText(failedText);
    await expect(field(page)).toHaveValue("Call the dentist");
    await expect(statusRegion(page)).toHaveText(failedText);
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator("h1")).toHaveText("Inbox");

    await capture(page, "   ");
    await expect(errorText(page)).toHaveText(emptyText);
    await field(page).press("a");
    await expect(errorText(page)).toHaveText("");
  });
}

test("a retry after a failure sends the same id, so a save that did commit isn't doubled", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  const ids: (string | null)[] = [];
  await interceptCapture(page, async (route, attempt) => {
    ids.push(submittedId(route));
    if (attempt > 1) {
      await route.continue();
      return;
    }
    await route.fetch();
    await route.fulfill({ status: 500 });
  });
  await capture(page, "Renew passport");
  await expect(errorText(page)).toHaveText(failedText);
  await captureButton(page).click();

  await expect(rows(page)).toHaveCount(1);
  await expect(statusRegion(page)).toHaveText("Captured “Renew passport”.");
  expect(ids[0]).not.toBeNull();
  expect(ids[1]).toBe(ids[0]);
  await page.reload();
  await expect(rows(page)).toHaveCount(1);
});

test("editing the text after a failure sends a different id", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  const ids: (string | null)[] = [];
  await interceptCapture(page, async (route, attempt) => {
    ids.push(submittedId(route));
    if (attempt > 1) await route.continue();
    else await route.fulfill({ status: 500 });
  });
  await capture(page, "Renew passport");
  await expect(errorText(page)).toHaveText(failedText);
  await capture(page, "Renew passport today");

  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Renew passport today");
  expect(ids[0]).not.toBeNull();
  expect(ids[1]).not.toBe(ids[0]);
});

test("text typed while a save is in flight is kept, after the text that failed", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  const ids: (string | null)[] = [];
  await interceptCapture(page, async (route, attempt) => {
    ids.push(submittedId(route));
    if (attempt > 1) {
      await route.continue();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.fulfill({ status: 500 });
  });
  await capture(page, "Get quotes for the roof");
  await field(page).fill("Second thought");

  await expect(errorText(page)).toHaveText(failedText);
  await expect(field(page)).toHaveValue(
    "Get quotes for the roof Second thought",
  );
  await captureButton(page).click();
  await expect(rows(page)).toHaveCount(1);
  expect(ids[0]).not.toBeNull();
  expect(ids[1]).not.toBe(ids[0]);
});

test("capturing on a later page shows no pending row and ends on the first page", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo, { seed: true });
  await page.getByRole("link", { name: "Older tasks" }).click();
  await expect(page).toHaveURL(/\?cursor=/);
  await interceptCapture(page, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await capture(page, "Call the plumber");

  await expect(captureButton(page)).toHaveAccessibleName("Capturing…");
  await expect(page.getByText("Saving…")).toHaveCount(0);
  await expect(page).toHaveURL(
    (url) => url.pathname === "/inbox" && url.search === "",
  );
  await expect(rows(page).first().locator("label")).toHaveText(
    "Call the plumber",
  );
  await expect(statusRegion(page)).toHaveText("Captured “Call the plumber”.");
});

test("posting the same id twice without a browser is one task", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  const form = {
    intent: "capture",
    id: crypto.randomUUID(),
    title: "Renew passport",
  };
  const headers = { Origin: new URL(page.url()).origin };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await page.request.post("/inbox", {
      form,
      headers,
      maxRedirects: 0,
    });
    expect(response.status()).toBe(303);
  }
  await page.reload();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Renew passport");
});

test.describe("without JavaScript", () => {
  async function openPlain(
    page: Page,
    browser: Browser,
    testInfo: TestInfo,
  ): Promise<Page> {
    await openInbox(page, testInfo);
    const plain = await withoutJavaScript(page, browser, testInfo);
    await plain.goto("/inbox");
    return plain;
  }

  test("a capture posts, redirects and shows the task first", async ({
    page,
    browser,
  }, testInfo) => {
    const plain = await openPlain(page, browser, testInfo);
    await field(plain).fill("Renew passport");
    await captureButton(plain).click();
    await expect(plain).toHaveURL((url) => url.pathname === "/inbox");
    await expect(rows(plain).first()).toContainText("Renew passport");
    await plain.context().close();
  });

  test("too long and empty come back with the text, the message and focus", async ({
    page,
    browser,
  }, testInfo) => {
    const plain = await openPlain(page, browser, testInfo);
    await field(plain).fill("a".repeat(501));
    await captureButton(plain).click();
    await expect(errorText(plain)).toHaveText(tooLongText);
    await expect(counter(plain)).toHaveText("501 / 500");
    await expect(field(plain)).toHaveValue("a".repeat(501));
    await expect(field(plain)).toBeFocused();

    await field(plain).fill("   ");
    await captureButton(plain).click();
    await expect(errorText(plain)).toHaveText(emptyText);
    await expect(field(plain)).toBeFocused();
    await plain.context().close();
  });
});

for (const size of [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test(`${String(size.width)} px wide keeps the form inside the page`, async ({
    page,
  }, testInfo) => {
    await openInbox(page, testInfo);
    await page.setViewportSize(size);
    const fits = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      );
    const checkLayout = async () => {
      expect(await fits()).toBe(true);
      const button = await captureButton(page).boundingBox();
      const wrapper = await field(page).locator("xpath=..").boundingBox();
      const input = await field(page).boundingBox();
      if (button === null || wrapper === null || input === null) {
        throw new Error("The form has no box.");
      }
      expect(button.height).toBeGreaterThanOrEqual(44);
      expect(button.x).toBeGreaterThanOrEqual(wrapper.x);
      expect(button.x + button.width).toBeLessThanOrEqual(
        wrapper.x + wrapper.width,
      );
      expect(button.y).toBeGreaterThanOrEqual(wrapper.y);
      expect(button.y + button.height).toBeLessThanOrEqual(
        wrapper.y + wrapper.height,
      );
      expect(input.width).toBeGreaterThanOrEqual(120);
      // A long placeholder is cut with an ellipsis rather than wrapped.
      const overflow = await field(page).evaluate(
        (element) => getComputedStyle(element).textOverflow,
      );
      expect(overflow).toBe("ellipsis");
    };
    await field(page).fill("a".repeat(501));
    await expect(errorText(page)).toHaveText(tooLongText);
    await checkLayout();

    await interceptCapture(page, failWith(500));
    await capture(page, "Renew passport");
    await expect(errorText(page)).toHaveText(failedText);
    await checkLayout();
  });
}

test("the keyboard reaches the field, captures with Enter and keeps focus there", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await tabTo(page, field(page));
  await page.keyboard.type("Organize a meetup");
  await page.keyboard.press("Enter");
  await expect(rows(page).first()).toContainText("Organize a meetup");
  await expect(field(page)).toBeFocused();
});

test("the capture states are accessible", async ({ page }, testInfo) => {
  await openInbox(page, testInfo);
  await expectNoSeriousViolations(page);

  await field(page).fill("a".repeat(501));
  await expect(errorText(page)).toHaveText(tooLongText);
  await expectNoSeriousViolations(page);

  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await interceptCapture(page, async (route) => {
    await gate;
    await route.continue();
  });
  await capture(page, "Get quotes for the roof");
  await expect(rows(page).first()).toContainText("Saving…");
  await expectNoSeriousViolations(page);
  release();
  await expect(rows(page).first()).toContainText("Captured just now");

  await page.unroute(capturePattern);
  await interceptCapture(page, failWith(500));
  await capture(page, "Renew passport");
  await expect(errorText(page)).toHaveText(failedText);
  await expectNoSeriousViolations(page);
});
