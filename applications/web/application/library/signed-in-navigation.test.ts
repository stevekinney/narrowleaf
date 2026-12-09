import { expect, test } from "vitest";
import {
  ariaCurrentFor,
  isInboxCurrent,
  isProfileCurrent,
  skipLinkTextFor,
} from "./signed-in-navigation.ts";

test("the skip link names where it lands", () => {
  expect(skipLinkTextFor("/inbox")).toBe("Skip to your tasks");
  expect(skipLinkTextFor("/inbox/done")).toBe("Skip to completed tasks");
  expect(skipLinkTextFor("/profile")).toBe("Skip to your profile");
  expect(skipLinkTextFor("/inbox/")).toBe("Skip to your tasks");
  expect(skipLinkTextFor("/unknown")).toBe("Skip to your tasks");
});

test("the Inbox link is current on the Inbox and on Done", () => {
  expect(isInboxCurrent("/inbox")).toBe(true);
  expect(isInboxCurrent("/inbox/done")).toBe(true);
  expect(isInboxCurrent("/inbox/")).toBe(true);
  expect(isInboxCurrent("/profile")).toBe(false);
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
