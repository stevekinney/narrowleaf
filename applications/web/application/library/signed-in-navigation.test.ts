import { expect, test } from "vitest";
import {
  ariaCurrentFor,
  isFocusCurrent,
  isInboxCurrent,
  isProfileCurrent,
  skipLinkTextFor,
} from "./signed-in-navigation.ts";

test("the skip link names where it lands", () => {
  expect(skipLinkTextFor("/inbox")).toBe("Skip to your tasks");
  expect(skipLinkTextFor("/inbox/done")).toBe("Skip to completed tasks");
  expect(skipLinkTextFor("/profile")).toBe("Skip to your profile");
  expect(skipLinkTextFor("/focus")).toBe("Skip to your next actions");
  expect(skipLinkTextFor(`/inbox/${crypto.randomUUID()}/clarify`)).toBe(
    "Skip to your next action",
  );
  expect(skipLinkTextFor("/inbox/")).toBe("Skip to your tasks");
  expect(skipLinkTextFor("/unknown")).toBe("Skip to your tasks");
});

test("the Inbox link is current on the Inbox and on Done", () => {
  expect(isInboxCurrent("/inbox")).toBe(true);
  expect(isInboxCurrent("/inbox/done")).toBe(true);
  expect(isInboxCurrent("/inbox/")).toBe(true);
  expect(isInboxCurrent("/profile")).toBe(false);
});

test("the Inbox link is current on Clarify, which starts there, and not on Focus", () => {
  expect(isInboxCurrent("/inbox/abc/clarify")).toBe(true);
  expect(isInboxCurrent("/inbox/abc/clarify/")).toBe(true);
  expect(isInboxCurrent("/inbox/abc/other")).toBe(false);
  expect(isInboxCurrent("/focus")).toBe(false);
});

test("the Focus link is current only on /focus", () => {
  expect(isFocusCurrent("/focus")).toBe(true);
  expect(isFocusCurrent("/focus/")).toBe(true);
  expect(isFocusCurrent("/inbox")).toBe(false);
  expect(isFocusCurrent("/focus/other")).toBe(false);
  expect(ariaCurrentFor(isFocusCurrent("/focus"))).toBe("page");
});

test("Profile is current only on /profile", () => {
  expect(isProfileCurrent("/profile")).toBe(true);
  expect(isProfileCurrent("/profile/")).toBe(true);
  expect(isProfileCurrent("/inbox")).toBe(false);
  expect(isProfileCurrent("/profile/passkeys")).toBe(false);
});

test("aria-current is `page` on the current link and absent on the others", () => {
  expect(ariaCurrentFor(isProfileCurrent("/profile"))).toBe("page");
  expect(ariaCurrentFor(isProfileCurrent("/inbox"))).toBeUndefined();
  expect(ariaCurrentFor(isInboxCurrent("/inbox/done"))).toBe("page");
  expect(ariaCurrentFor(isInboxCurrent("/profile"))).toBeUndefined();
});
