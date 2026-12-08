import { expect, test } from "vitest";
import { safeReturnPath } from "./return-path.ts";

const requestUrl = "http://example.com/sign-in";

test.each(["/inbox/done", "/profile?x=1"])("%s passes", (value) => {
  expect(safeReturnPath(value, requestUrl)).toBe(value);
});

test.each([
  "//evil.com",
  "/\\evil.com",
  "/\t/evil.com",
  "https://evil.com/",
  "javascript:alert(1)",
  "",
  null,
])("%j becomes /inbox", (value) => {
  expect(safeReturnPath(value, requestUrl)).toBe("/inbox");
});

test("a URL works as the second argument", () => {
  expect(safeReturnPath("/profile", new URL(requestUrl))).toBe("/profile");
});
