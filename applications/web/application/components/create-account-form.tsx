import { Button } from "@narrowleaf/components/button";
import { Input } from "@narrowleaf/components/input";
import { Label } from "@narrowleaf/components/label";
import { Notice } from "@narrowleaf/components/notice";
import CircleAlert from "lucide-react/icons/circle-alert";
import Key from "lucide-react/icons/key";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SyntheticEvent,
  type RefObject,
} from "react";
import {
  runCreateAccountCeremony,
  type CeremonyFailureReason,
  type CeremonyResult,
} from "../library/authentication/create-account-ceremony.ts";

export const passkeyAddressFootnote =
  "Passkeys belong to this site's address. One made on the preview site won't sign you in here.";

type NoticeKey = "unsupported" | CeremonyFailureReason;
type Phase = "idle" | "running" | "waiting";
type FocusTarget = "displayName" | "inviteCode" | "button";
type FieldErrors = { displayName?: string; inviteCode?: string };

const noScriptNotice = {
  tone: "warning",
  title: "Passkeys need JavaScript",
  body: "Turn JavaScript on for this site to create an account. Once you’re in, capturing works without it.",
} as const;

const notices = {
  unsupported: {
    tone: "destructive",
    title: "This browser can't use passkeys",
    body: "Try a current version of Safari, Chrome, Edge or Firefox, or a phone with a screen lock.",
  },
  "prompt-closed": {
    tone: "warning",
    title: "Account not created",
    body: "The passkey prompt was closed, or this device has no passkey for this site. Passkeys made on the preview site don’t work here.",
  },
  "attempt-ended": {
    tone: "warning",
    title: "That sign-in attempt has ended",
    body: "Attempts last ten minutes and work once. Start again.",
  },
  "rate-limited": {
    tone: "destructive",
    title: "Too many attempts",
    body: "Wait a minute, then try again.",
  },
  "server-error": {
    tone: "destructive",
    title: "Account not created",
    body: "Try again.",
  },
} as const satisfies Record<
  NoticeKey,
  { tone: "warning" | "destructive"; title: string; body: string }
>;

const inputClassName =
  "min-h-12 text-base sm:min-h-11 aria-invalid:border-destructive";

function textOf(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}

/** What the page shows for a result that didn't end in a session. */
function outcomeOf(result: Exclude<CeremonyResult, { status: "signed-up" }>): {
  notice: NoticeKey | null;
  fieldErrors: FieldErrors;
  focus: FocusTarget;
  waitSeconds: number | null;
} {
  const none = { notice: null, fieldErrors: {}, waitSeconds: null };
  if (result.status === "field-errors") {
    const { displayName, inviteCode } = result.fieldErrors;
    const fieldErrors: FieldErrors = {};
    if (displayName !== undefined) fieldErrors.displayName = displayName;
    if (inviteCode !== undefined) fieldErrors.inviteCode = inviteCode;
    if (displayName === undefined && inviteCode === undefined) {
      return { ...none, notice: "server-error", focus: "button" };
    }
    const focus = displayName === undefined ? "inviteCode" : "displayName";
    return { ...none, fieldErrors, focus };
  }
  if (result.reason === "rate-limited") {
    const waitSeconds = result.retryAfterSeconds ?? 60;
    return { ...none, notice: "rate-limited", focus: "button", waitSeconds };
  }
  return { ...none, notice: result.reason, focus: "button" };
}

function useBrowserCapabilities() {
  const [hydrated, setHydrated] = useState(false);
  const [supported, setSupported] = useState(false);
  const [timeZone, setTimeZone] = useState("");
  useEffect(() => {
    setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    setSupported("PublicKeyCredential" in window);
    setHydrated(true);
  }, []);
  return { hydrated, supported, timeZone };
}

type FieldRefs = {
  displayName: RefObject<HTMLInputElement | null>;
  inviteCode: RefObject<HTMLInputElement | null>;
  button: RefObject<HTMLButtonElement | null>;
};

/** Moves focus once the form is idle again, so a disabled button is never the target. */
function useFocusRequests(phase: Phase) {
  const displayName = useRef<HTMLInputElement>(null);
  const inviteCode = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<FocusTarget | null>(null);
  useEffect(() => {
    if (target === null || phase !== "idle") return;
    ({ displayName, inviteCode, button })[target].current?.focus();
    setTarget(null);
  }, [target, phase]);
  const refs: FieldRefs = { displayName, inviteCode, button };
  return { refs, requestFocus: setTarget };
}

/** The rate-limit wait: the button comes back after `waitSeconds`, and takes focus. */
function useWait(phase: Phase, waitSeconds: number, onDone: () => void): void {
  useEffect(() => {
    if (phase !== "waiting") return;
    const timer = setTimeout(onDone, waitSeconds * 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [phase, waitSeconds, onDone]);
}

function useCreateAccount(returnPath: string | null) {
  const capabilities = useBrowserCapabilities();
  const [phase, setPhase] = useState<Phase>("idle");
  const [noticeKey, setNoticeKey] = useState<NoticeKey | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [waitSeconds, setWaitSeconds] = useState(60);
  const { refs, requestFocus } = useFocusRequests(phase);
  const running = useRef(false);

  useEffect(() => {
    if (capabilities.hydrated && !capabilities.supported) {
      setNoticeKey("unsupported");
    }
  }, [capabilities.hydrated, capabilities.supported]);

  const endWait = useCallback(() => {
    running.current = false;
    setPhase("idle");
    requestFocus("button");
  }, [requestFocus]);
  useWait(phase, waitSeconds, endWait);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    running.current = true;
    setNoticeKey(null);
    setFieldErrors({});
    setPhase("running");
    const form = new FormData(event.currentTarget);
    const result = await runCreateAccountCeremony({
      form,
      inviteCode: textOf(form.get("inviteCode")),
      returnPath,
    });
    if (result.status === "signed-up") {
      window.location.assign(result.redirectTo);
      return;
    }
    const outcome = outcomeOf(result);
    setNoticeKey(outcome.notice);
    setFieldErrors(outcome.fieldErrors);
    if (outcome.waitSeconds !== null) {
      setWaitSeconds(outcome.waitSeconds);
      setPhase("waiting");
      return;
    }
    running.current = false;
    setPhase("idle");
    requestFocus(outcome.focus);
  }

  return { ...capabilities, phase, noticeKey, fieldErrors, refs, submit };
}

type FieldProperties = {
  error: string | undefined;
  inputRef: RefObject<HTMLInputElement | null>;
};

function FieldError({ id, message }: { id: string; message: string }) {
  return (
    <p id={id} className="flex items-center gap-1.5 text-sm text-destructive">
      <CircleAlert size={14} aria-hidden="true" className="shrink-0" />
      {message}
    </p>
  );
}

function DisplayNameField({ error, inputRef }: FieldProperties) {
  const describedBy =
    error === undefined
      ? "display-name-help"
      : "display-name-help display-name-error";
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="display-name" className="text-sm font-semibold">
        Display name
      </Label>
      <Input
        ref={inputRef}
        id="display-name"
        name="displayName"
        type="text"
        placeholder="Alex"
        autoComplete="nickname"
        dir="auto"
        required
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={describedBy}
        className={inputClassName}
      />
      <p
        id="display-name-help"
        className="text-sm leading-[1.45] text-muted-foreground"
      >
        Shown to you in Narrowleaf and saved with your passkey so you can pick
        it out later.
      </p>
      {error === undefined ? null : (
        <FieldError id="display-name-error" message={error} />
      )}
    </div>
  );
}

function InviteCodeField({ error, inputRef }: FieldProperties) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="invite-code" className="text-sm font-semibold">
        Invite code
      </Label>
      <Input
        ref={inputRef}
        id="invite-code"
        name="inviteCode"
        type="text"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        required
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? undefined : "invite-code-error"}
        className={inputClassName}
      />
      {error === undefined ? null : (
        <FieldError id="invite-code-error" message={error} />
      )}
    </div>
  );
}

type CreateAccountFormProperties = {
  returnPath: string | null;
  signInHref: string;
};

export function CreateAccountForm({
  returnPath,
  signInHref,
}: CreateAccountFormProperties) {
  const state = useCreateAccount(returnPath);
  const running = state.phase !== "idle";
  const notice = state.noticeKey === null ? null : notices[state.noticeKey];
  const disabled = !state.hydrated || !state.supported || running;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-3xl leading-[1.15] font-semibold sm:text-2xl sm:leading-[1.2]">
          Create an account
        </h1>
        <p className="text-muted-foreground">
          No email or password. Your device keeps a passkey that signs you in.
        </p>
      </div>
      <noscript>
        <Notice role="alert" {...noScriptNotice} />
      </noscript>
      {notice === null ? null : (
        <div>
          <Notice role="alert" {...notice} />
        </div>
      )}
      <form
        noValidate
        data-hydrated={state.hydrated ? "true" : undefined}
        aria-busy={state.phase === "running" ? "true" : undefined}
        onSubmit={(event) => void state.submit(event)}
        className="flex flex-col gap-6"
      >
        <DisplayNameField
          error={state.fieldErrors.displayName}
          inputRef={state.refs.displayName}
        />
        <InviteCodeField
          error={state.fieldErrors.inviteCode}
          inputRef={state.refs.inviteCode}
        />
        <input type="hidden" name="purpose" value="sign-up" />
        <input type="hidden" name="timeZone" value={state.timeZone} />
        <Button
          ref={state.refs.button}
          type="submit"
          disabled={disabled}
          className="min-h-12 w-full sm:min-h-11 md:min-h-11"
        >
          <Key size={18} aria-hidden="true" />
          Create a passkey and continue
        </Button>
      </form>
      <p className="text-sm leading-normal text-muted-foreground sm:hidden">
        {passkeyAddressFootnote}
      </p>
      <p className="hidden border-t border-border pt-5 text-center text-sm text-muted-foreground sm:block">
        Already have an account?{" "}
        <a
          href={signInHref}
          className="inline-flex min-h-11 items-center px-2 font-semibold"
        >
          Sign in
        </a>
      </p>
    </div>
  );
}
