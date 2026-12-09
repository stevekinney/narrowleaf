import { Button } from "@narrowleaf/components/button";
import type {
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import { useEffect, useRef, useState, type Ref } from "react";
import { useRevalidator } from "react-router";

const tryAgain = "Passkey not added. Try again.";
const alreadyHere =
  "Passkey not added. This device already has one for Narrowleaf.";
const defaultWaitSeconds = 60;
const noteId = "add-passkey-note";

type Outcome =
  | { status: "added" }
  | { status: "session-ended" }
  | { status: "failed"; message: string; waitSeconds: number | null };

function failed(message: string, waitSeconds: number | null = null): Outcome {
  return { status: "failed", message, waitSeconds };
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

function isCreationOptions(
  value: unknown,
): value is PublicKeyCredentialCreationOptionsJSON {
  return (
    isRecord(value) &&
    typeof value.challenge === "string" &&
    isRecord(value.rp) &&
    isRecord(value.user) &&
    Array.isArray(value.pubKeyCredParams)
  );
}

/** A whole number of seconds from 1 to 3600, else a minute. */
function waitSecondsOf(body: unknown): number {
  const seconds = isRecord(body) ? body.retryAfterSeconds : undefined;
  return typeof seconds === "number" &&
    Number.isInteger(seconds) &&
    seconds >= 1 &&
    seconds <= 3600
    ? seconds
    : defaultWaitSeconds;
}

/** What a response that isn't a success means, for either of the two calls. */
function outcomeForFailure(status: number, body: unknown): Outcome {
  if (status === 401) return { status: "session-ended" };
  if (status === 429) return failed(tryAgain, waitSecondsOf(body));
  const code = isRecord(body) ? body.error : undefined;
  if (status === 409 && code === "already_registered") {
    return failed(alreadyHere);
  }
  return failed(tryAgain);
}

async function post(path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return await fetch(path, {
    method: "POST",
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** The browser's prompt. `InvalidStateError` means this device already holds a passkey from here. */
async function register(
  optionsJSON: PublicKeyCredentialCreationOptionsJSON,
): Promise<RegistrationResponseJSON | Outcome> {
  try {
    const { startRegistration } = await import("@simplewebauthn/browser");
    return await startRegistration({ optionsJSON });
  } catch (error) {
    const name = isRecord(error) ? error.name : undefined;
    return failed(name === "InvalidStateError" ? alreadyHere : tryAgain);
  }
}

async function ceremony(): Promise<Outcome> {
  const start = await post("/profile/passkeys/start");
  const startBody = await readJson(start);
  if (start.status !== 200) return outcomeForFailure(start.status, startBody);
  const options = isRecord(startBody) ? startBody.options : undefined;
  if (!isCreationOptions(options)) return failed(tryAgain);

  const registration = await register(options);
  if ("status" in registration) return registration;

  const finish = await post("/profile/passkeys/finish", {
    response: registration,
  });
  if (finish.status === 200) return { status: "added" };
  return outcomeForFailure(finish.status, await readJson(finish));
}

/** Runs the two requests and the prompt, and says how it ended. It never throws. */
async function runCeremony(): Promise<Outcome> {
  try {
    return await ceremony();
  } catch {
    return failed(tryAgain);
  }
}

type Phase = "idle" | "running" | "waiting";

/** The ceremony's state. `running` is a ref too, so two clicks in one tick start one ceremony. */
function useAddPasskey(onAdded: () => void) {
  const revalidator = useRevalidator();
  const [phase, setPhase] = useState<Phase>("idle");
  const [failure, setFailure] = useState<string | null>(null);
  const [waitSeconds, setWaitSeconds] = useState(defaultWaitSeconds);
  const running = useRef(false);

  useEffect(() => {
    if (phase !== "waiting") return;
    const timer = setTimeout(() => {
      running.current = false;
      setPhase("idle");
    }, waitSeconds * 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [phase, waitSeconds]);

  async function add() {
    if (running.current) return;
    running.current = true;
    setFailure(null);
    setPhase("running");
    const outcome = await runCeremony();
    if (outcome.status === "session-ended") {
      window.location.assign("/sign-in?return=%2Fprofile&notice=session-ended");
      return;
    }
    if (outcome.status === "failed") {
      setFailure(outcome.message);
      if (outcome.waitSeconds !== null) {
        setWaitSeconds(outcome.waitSeconds);
        setPhase("waiting");
        return;
      }
    } else {
      onAdded();
      void revalidator.revalidate();
    }
    running.current = false;
    setPhase("idle");
  }

  return { phase, failure, add };
}

type AddPasskeyProperties = {
  hydrated: boolean;
  buttonRef: Ref<HTMLButtonElement>;
  onAdded: () => void;
};

/**
 * The button, the one block under it, and the ceremony. The button stays focusable while it works
 * (`aria-disabled`, not `disabled`), so focus never leaves it.
 */
export function AddPasskey({
  hydrated,
  buttonRef,
  onAdded,
}: AddPasskeyProperties) {
  const { phase, failure, add } = useAddPasskey(onAdded);
  const supported = hydrated && "PublicKeyCredential" in window;
  const showsFailure = failure !== null;
  const showsUnsupported = hydrated && !supported;
  const hasNote = showsFailure || showsUnsupported;
  return (
    <div className="flex flex-col gap-2">
      <Button
        ref={buttonRef}
        id="add-passkey"
        type="button"
        variant="secondary"
        disabled={!supported}
        aria-disabled={phase === "idle" ? undefined : true}
        aria-describedby={hydrated && !hasNote ? undefined : noteId}
        onClick={() => {
          void add();
        }}
        className="min-h-11 w-full font-semibold sm:w-auto sm:self-start md:min-h-11"
      >
        {phase === "running" ? "Adding…" : "Add a passkey"}
      </Button>
      <noscript>
        <p id={noteId} className="text-sm text-muted-foreground">
          Turn JavaScript on to add a passkey.
        </p>
      </noscript>
      <AddPasskeyNote failure={failure} unsupported={showsUnsupported} />
    </div>
  );
}

/** The one inline block: a failure (announced) or the static note for a browser without passkeys. */
function AddPasskeyNote({
  failure,
  unsupported,
}: {
  failure: string | null;
  unsupported: boolean;
}) {
  if (failure !== null) {
    return (
      <p id={noteId} role="alert" className="text-sm text-destructive">
        {failure}
      </p>
    );
  }
  if (!unsupported) return null;
  return (
    <p id={noteId} className="text-sm text-muted-foreground">
      {"This browser can't create passkeys."}
    </p>
  );
}
