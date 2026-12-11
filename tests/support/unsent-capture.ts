import { expect, type Page } from "@playwright/test";
import { field, selectionOf } from "./live-inbox.ts";

export const draft = "Half a thought, still typing";

/** Puts a half-typed draft in the capture field, focused, with a selection in the middle of it. */
export async function typeDraftWithSelection(page: Page): Promise<void> {
  await field(page).fill(draft);
  await field(page).focus();
  await field(page).evaluate((element) => {
    if (element instanceof HTMLInputElement) element.setSelectionRange(5, 9);
  });
}

export async function expectDraftUntouched(page: Page): Promise<void> {
  await expect(field(page)).toHaveValue(draft);
  await expect(field(page)).toBeFocused();
  expect(await selectionOf(page)).toEqual([5, 9]);
}
