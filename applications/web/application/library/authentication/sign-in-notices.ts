export type SignInNoticeKey =
  | "signed-out"
  | "session-ended"
  | "cancelled"
  | "no-passkey"
  | "expired"
  | "rate-limited"
  | "unsupported"
  | "no-javascript";

export type SignInNotice = {
  tone: "success" | "info" | "warning" | "destructive";
  role: "status" | "alert";
  title: string;
  body: string;
};

// The copy and tones are the sign-in boards'. The apostrophes are the boards' too: straight in
// "You're signed out" and "This browser can't use passkeys", curly everywhere else.
export const signInNotices: Record<SignInNoticeKey, SignInNotice> = {
  "signed-out": {
    tone: "success",
    role: "status",
    title: "You're signed out",
    body: "This browser no longer has access to your lists.",
  },
  "session-ended": {
    tone: "info",
    role: "status",
    title: "Your session ended",
    body: "Sign in to pick up where you left off. Anything you were typing is still on this device.",
  },
  cancelled: {
    tone: "warning",
    role: "alert",
    title: "Sign-in didn’t finish",
    body: "The passkey prompt was closed, or this device has no passkey for this site. Passkeys made on the preview site don’t work here.",
  },
  "no-passkey": {
    tone: "destructive",
    role: "alert",
    title: "We don’t recognize that passkey",
    body: "It isn’t linked to a Narrowleaf account on this site. Use a different passkey, or create an account.",
  },
  expired: {
    tone: "warning",
    role: "alert",
    title: "That sign-in attempt has ended",
    body: "Attempts last ten minutes and work once. Start again.",
  },
  "rate-limited": {
    tone: "destructive",
    role: "alert",
    title: "Too many attempts",
    body: "Wait a minute, then try again.",
  },
  unsupported: {
    tone: "destructive",
    role: "alert",
    title: "This browser can't use passkeys",
    body: "Try a current version of Safari, Chrome, Edge or Firefox, or a phone with a screen lock.",
  },
  "no-javascript": {
    tone: "warning",
    role: "alert",
    title: "Passkeys need JavaScript",
    body: "Turn JavaScript on for this site to sign in. Once you’re in, capturing works without it.",
  },
};

/** What the passkey endpoints' `error` codes mean to the person. Anything unknown reads as a closed prompt. */
export function noticeForErrorCode(
  code: string,
): "no-passkey" | "expired" | "rate-limited" | "cancelled" {
  switch (code) {
    case "unknown_credential":
      return "no-passkey";
    case "attempt_expired":
    case "attempt_missing":
      return "expired";
    case "rate_limited":
      return "rate-limited";
    default:
      return "cancelled";
  }
}

/** The notice a redirect asks for with `?notice=`, or `null` for anything else. */
export function noticeForQuery(
  value: string | null,
): "signed-out" | "session-ended" | null {
  return value === "signed-out" || value === "session-ended" ? value : null;
}

const defaultWaitSeconds = 60;
const longestWaitSeconds = 3600;

/** A `Retry-After` made only of digits and worth 1 to 3600 seconds, else a minute. */
export function parseRetryAfter(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) return defaultWaitSeconds;
  const seconds = Number(value);
  return seconds >= 1 && seconds <= longestWaitSeconds
    ? seconds
    : defaultWaitSeconds;
}
