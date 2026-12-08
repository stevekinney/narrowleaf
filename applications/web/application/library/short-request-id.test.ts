import { expect, test } from "vitest";
import { shortRequestId } from "./short-request-id.ts";

test("a Ray ID gives its first 12 hexadecimal characters in groups", () => {
  expect(shortRequestId("8f3a91c24be7aa01-IAD")).toBe("req 8f3a-91c2-4be7");
});

test("a UUID gives its first 12 hexadecimal characters in groups", () => {
  expect(shortRequestId("2c7104ad-9e10-4f3b-8a11-0123456789ab")).toBe(
    "req 2c71-04ad-9e10",
  );
});

test("fewer than 12 characters gives the groups there are", () => {
  expect(shortRequestId("abcde")).toBe("req abcd-e");
});

test("no hexadecimal characters gives null", () => {
  expect(shortRequestId("xyz")).toBeNull();
});
