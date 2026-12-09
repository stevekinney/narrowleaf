import { describe, expect, it } from "vitest";
import {
  noticeForErrorCode,
  noticeForQuery,
  parseRetryAfter,
  signInNotices,
  type SignInNoticeKey,
} from "./sign-in-notices.ts";

describe("noticeForErrorCode", () => {
  it.each([
    ["unknown_credential", "no-passkey"],
    ["attempt_expired", "expired"],
    ["attempt_missing", "expired"],
    ["rate_limited", "rate-limited"],
    ["verification_failed", "cancelled"],
    ["unsupported_purpose", "cancelled"],
    ["something_new", "cancelled"],
    ["", "cancelled"],
  ])("%s is the %s notice", (code, expected) => {
    expect(noticeForErrorCode(code)).toBe(expected);
  });
});

describe("noticeForQuery", () => {
  it.each([
    ["signed-out", "signed-out"],
    ["session-ended", "session-ended"],
    ["other", null],
    ["Signed-Out", null],
    ["", null],
    [null, null],
  ])("%s gives %s", (value, expected) => {
    expect(noticeForQuery(value)).toBe(expected);
  });
});

describe("parseRetryAfter", () => {
  it.each([
    ["2", 2],
    ["60", 60],
    ["3600", 3600],
    ["3601", 60],
    ["0", 60],
    ["-5", 60],
    ["1.5", 60],
    ["soon", 60],
    ["Wed, 21 Oct 2026 07:28:00 GMT", 60],
    ["", 60],
    [" 5", 60],
    [null, 60],
  ])("%s waits %s seconds", (value, expected) => {
    expect(parseRetryAfter(value)).toBe(expected);
  });
});

describe("signInNotices", () => {
  const expected: [SignInNoticeKey, string, string, string][] = [
    ["signed-out", "success", "status", "You're signed out"],
    ["session-ended", "info", "status", "Your session ended"],
    ["cancelled", "warning", "alert", "Sign-in didn’t finish"],
    ["no-passkey", "destructive", "alert", "We don’t recognize that passkey"],
    ["expired", "warning", "alert", "That sign-in attempt has ended"],
    ["rate-limited", "destructive", "alert", "Too many attempts"],
    ["unsupported", "destructive", "alert", "This browser can't use passkeys"],
    ["no-javascript", "warning", "alert", "Passkeys need JavaScript"],
  ];

  for (const [key, tone, role, title] of expected) {
    it(`${key} has the tone, role and title the board gives`, () => {
      expect(signInNotices[key]).toMatchObject({ tone, role, title });
    });
  }

  it("has a body for every notice", () => {
    expect(Object.keys(signInNotices)).toHaveLength(expected.length);
    for (const notice of Object.values(signInNotices)) {
      expect(notice.body.length).toBeGreaterThan(10);
    }
  });
});
