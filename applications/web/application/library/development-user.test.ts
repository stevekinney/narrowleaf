import { expect, test } from "vitest";
import { developmentUserName } from "./development-user.ts";

test("a non-empty string is the name", () => {
  expect(developmentUserName({ NARROWLEAF_DEV_USER: "dev-alex" })).toBe(
    "dev-alex",
  );
});

test("a missing, empty or non-string value is undefined", () => {
  expect(developmentUserName({})).toBeUndefined();
  expect(developmentUserName({ NARROWLEAF_DEV_USER: "" })).toBeUndefined();
  expect(developmentUserName({ NARROWLEAF_DEV_USER: 1 })).toBeUndefined();
});
