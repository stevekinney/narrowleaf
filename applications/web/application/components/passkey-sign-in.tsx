import { Button } from "@narrowleaf/components/button";
import { Notice } from "@narrowleaf/components/notice";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import Key from "lucide-react/icons/key";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  noticeForErrorCode,
  parseRetryAfter,
  signInNotices,
  type SignInNoticeKey,
} from "../library/authentication/sign-in-notices.ts";

type Outcome =
  | { status: "signed-in"; redirectTo: string }
  | { status: "failed"; notice: SignInNoticeKey; waitSeconds: number | null };

const jsonHeaders = { Accept: "application/json" };

function failed(notice: SignInNoticeKey, waitSeconds: number | null = null) {
  return { status: "failed", notice, waitSeconds } satisfies Outcome;
}

function rateLimited(response: Response): Outcome {
  const wait = parseRetryAfter(response.headers.get("Retry-After"));
  return failed("rate-limited", wait);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.json();
    return body;
  } catch {
    return undefined;
  }
}

function isRequestOptions(
  value: unknown,
): value is PublicKeyCredentialRequestOptionsJSON {
  return isRecord(value) && typeof value.challenge === "string";
}

// Step 1. The form has no `return`: the return path travels only on the finish URL.
async function requestOptions(): Promise<
  PublicKeyCredentialRequestOptionsJSON | Outcome
> {
  const form = new FormData();
  form.set("purpose", "sign-in");
  const response = await fetch("/auth/passkey/start", {
    method: "POST",
    body: form,
    headers: jsonHeaders,
  });
  if (response.status === 429) return rateLimited(response);
  if (response.status !== 200) return failed("cancelled");
  const body = await readJson(response);
  const options = isRecord(body) ? body.options : undefined;
  return isRequestOptions(options) ? options : failed("cancelled");
}

// Step 2. The library loads here, so the server render and the first bundle never carry it.
async function promptForPasskey(
  options: PublicKeyCredentialRequestOptionsJSON,
): Promise<AuthenticationResponseJSON | Outcome> {
  try {
    const { startAuthentication } = await import("@simplewebauthn/browser");
    return await startAuthentication({ optionsJSON: options });
  } catch {
    return failed("cancelled");
  }
}

function finishUrl(returnPath: string | null): string {
  const base = "/auth/passkey/finish";
  return returnPath === null
    ? base
    : `${base}?return=${encodeURIComponent(returnPath)}`;
}

// Step 3. Anything the table doesn't name reads as a closed prompt.
async function finishSignIn(
  assertion: AuthenticationResponseJSON,
  returnPath: string | null,
): Promise<Outcome> {
  const response = await fetch(finishUrl(returnPath), {
    method: "POST",
    body: JSON.stringify({ purpose: "sign-in", response: assertion }),
    headers: { ...jsonHeaders, "Content-Type": "application/json" },
  });
  if (response.status === 429) return rateLimited(response);
  const body = await readJson(response);
  if (response.status === 200) {
    const redirectTo = isRecord(body) ? body.redirectTo : undefined;
    if (typeof redirectTo === "string") {
      return { status: "signed-in", redirectTo };
    }
    return failed("cancelled");
  }
  if (response.status === 400 && isRecord(body)) {
    const code = body.error;
    if (typeof code === "string") return failed(noticeForErrorCode(code));
  }
  return failed("cancelled");
}

/** The three steps in order, and how they ended. It never throws. */
async function runSignIn(returnPath: string | null): Promise<Outcome> {
  try {
    const options = await requestOptions();
    if ("status" in options) return options;
    const assertion = await promptForPasskey(options);
    if ("status" in assertion) return assertion;
    return await finishSignIn(assertion, returnPath);
  } catch {
    return failed("cancelled");
  }
}

type Phase = "idle" | "running" | "waiting";
type Shown = { key: SignInNoticeKey; fromQuery: boolean };

/** Moves focus to the button once, when a failure has left it enabled. */
function useFocusRequest(phase: Phase) {
  const button = useRef<HTMLButtonElement>(null);
  const [requested, setRequested] = useState(false);
  useEffect(() => {
    if (!requested || phase !== "idle") return;
    button.current?.focus();
    setRequested(false);
  }, [requested, phase]);
  const request = useCallback(() => {
    setRequested(true);
  }, []);
  return { button, request };
}

function useSignIn(
  returnPath: string | null,
  queryNotice: "signed-out" | "session-ended" | null,
) {
  const [hydrated, setHydrated] = useState(false);
  const [supported, setSupported] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [waitSeconds, setWaitSeconds] = useState(60);
  const [shown, setShown] = useState<Shown | null>(
    queryNotice === null ? null : { key: queryNotice, fromQuery: true },
  );
  const { button, request: requestFocus } = useFocusRequest(phase);
  const running = useRef(false);

  useEffect(() => {
    const available = "PublicKeyCredential" in window;
    setSupported(available);
    setHydrated(true);
    if (!available) setShown({ key: "unsupported", fromQuery: false });
  }, []);

  useEffect(() => {
    if (phase !== "waiting") return;
    const timer = setTimeout(() => {
      running.current = false;
      setPhase("idle");
      requestFocus();
    }, waitSeconds * 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [phase, waitSeconds, requestFocus]);

  async function signIn() {
    if (running.current) return;
    running.current = true;
    setShown(null);
    setPhase("running");
    const outcome = await runSignIn(returnPath);
    if (outcome.status === "signed-in") {
      window.location.assign(outcome.redirectTo);
      return;
    }
    setShown({ key: outcome.notice, fromQuery: false });
    if (outcome.waitSeconds !== null) {
      setWaitSeconds(outcome.waitSeconds);
      setPhase("waiting");
      return;
    }
    running.current = false;
    setPhase("idle");
    requestFocus();
  }

  return { hydrated, supported, phase, shown, button, signIn };
}

function buttonLabel(phase: Phase, shown: Shown | null): string {
  if (phase === "running") return "Signing in…";
  if (shown?.key === "cancelled" || shown?.key === "expired") {
    return "Try again with a passkey";
  }
  return "Sign in with a passkey";
}

type PasskeySignInProperties = {
  returnPath: string | null;
  queryNotice: "signed-out" | "session-ended" | null;
};

export function PasskeySignIn({
  returnPath,
  queryNotice,
}: PasskeySignInProperties) {
  const state = useSignIn(returnPath, queryNotice);
  const noScript = signInNotices["no-javascript"];
  const disabled =
    !state.hydrated || !state.supported || state.phase !== "idle";
  const notice = state.shown === null ? null : signInNotices[state.shown.key];
  const noticeElement = notice === null ? null : <Notice {...notice} />;
  return (
    <div className="flex flex-col gap-6">
      {state.shown?.fromQuery === true ? (
        <div data-notice-source="query">{noticeElement}</div>
      ) : (
        noticeElement
      )}
      <noscript>
        <Notice {...noScript} />
        <style>{'[data-notice-source="query"] { display: none }'}</style>
      </noscript>
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-3xl leading-[1.15] font-semibold sm:text-2xl sm:leading-[1.2]">
          Sign in
        </h1>
        <p className="text-base leading-normal text-muted-foreground">
          Use the passkey saved on this device or your password manager.
        </p>
      </div>
      <Button
        ref={state.button}
        type="button"
        disabled={disabled}
        aria-busy={state.phase === "running" ? "true" : undefined}
        onClick={() => void state.signIn()}
        className="min-h-12 w-full gap-2.5 text-base sm:min-h-11 md:min-h-11"
      >
        <Key size={18} aria-hidden="true" />
        {buttonLabel(state.phase, state.shown)}
      </Button>
    </div>
  );
}
