import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { tabTo } from "./support/keyboard.ts";

const content =
  '<button>First</button><button>Second</button><p id="plain">Plain</p>';

test("not-found page has its heading and no serious violations", async ({
  page,
}) => {
  await page.goto("/no-such-page");
  await expect(page.locator("h1")).toHaveText("We couldn't find that");
  await expectNoSeriousViolations(page);
});

test("tabTo reaches a later control", async ({ page }) => {
  await page.setContent(content);
  const second = page.getByRole("button", { name: "Second" });
  await tabTo(page, second);
  await expect(second).toBeFocused();
});

test("tabTo fails when Tab can't reach the element", async ({ page }) => {
  await page.setContent(content);
  await expect(tabTo(page, page.locator("#plain"), 3)).rejects.toThrow(
    "Tab never reached",
  );
});
