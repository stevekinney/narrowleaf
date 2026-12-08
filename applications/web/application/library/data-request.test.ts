import { expect, test } from "vitest";
import { isDataRequest } from "./data-request.ts";

test.each(["http://example.com/inbox.data", "http://example.com/_.data"])(
  "%s is a data request",
  (url) => {
    expect(isDataRequest(new Request(url))).toBe(true);
  },
);

test("an Accept of application/json is a data request", () => {
  const request = new Request("http://example.com/inbox", {
    headers: { Accept: "application/json" },
  });
  expect(isDataRequest(request)).toBe(true);
});

test("a document request is not", () => {
  expect(isDataRequest(new Request("http://example.com/inbox"))).toBe(false);
  const request = new Request("http://example.com/inbox", {
    headers: { Accept: "text/html" },
  });
  expect(isDataRequest(request)).toBe(false);
});
