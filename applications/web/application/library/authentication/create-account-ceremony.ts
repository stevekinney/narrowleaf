import type {
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";

export type CeremonyFailureReason =
  "prompt-closed" | "attempt-ended" | "rate-limited" | "server-error";

export type CeremonyResult =
  | { status: "signed-up"; redirectTo: string }
  | { status: "field-errors"; fieldErrors: Record<string, string> }
  | {
      status: "failed";
      reason: CeremonyFailureReason;
      retryAfterSeconds?: number;
    };

type CeremonyDependencies = {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  startRegistration: (input: {
    optionsJSON: PublicKeyCredentialCreationOptionsJSON;
  }) => Promise<RegistrationResponseJSON>;
};

type CeremonyInput = {
  form: FormData;
  inviteCode: string;
  returnPath: string | null;
};

const defaultRetryAfterSeconds = 60;
const jsonHeaders = { Accept: "application/json" };

// The browser half of sign-up. It loads `@simplewebauthn/browser` only when the ceremony runs, so
// the server render and the first bundle never carry it.
const defaultDependencies: CeremonyDependencies = {
  fetch: (input, init) => globalThis.fetch(input, init),
  startRegistration: async (input) => {
    const { startRegistration } = await import("@simplewebauthn/browser");
    return await startRegistration(input);
  },
};

function failed(
  reason: CeremonyFailureReason,
  retryAfterSeconds?: number,
): CeremonyResult {
  return retryAfterSeconds === undefined
    ? { status: "failed", reason }
    : { status: "failed", reason, retryAfterSeconds };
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

/** A whole number of seconds from 1 to 3600, else a minute. */
function retryAfterOf(response: Response): number {
  const header = response.headers.get("Retry-After") ?? "";
  if (!/^\d+$/.test(header)) return defaultRetryAfterSeconds;
  const seconds = Number(header);
  return seconds >= 1 && seconds <= 3600 ? seconds : defaultRetryAfterSeconds;
}

function stringRecord(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  const strings = entries.filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return strings.length === entries.length ? Object.fromEntries(strings) : null;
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

/** What every status the two endpoints share means. `null` means the caller reads the 200 or the 400. */
async function sharedFailure(
  response: Response,
): Promise<CeremonyResult | null> {
  if (response.status === 429) {
    return failed("rate-limited", retryAfterOf(response));
  }
  if (response.status === 422) {
    const body = await readJson(response);
    const fieldErrors = isRecord(body) ? stringRecord(body.fieldErrors) : null;
    if (fieldErrors !== null && Object.keys(fieldErrors).length > 0) {
      return { status: "field-errors", fieldErrors };
    }
  }
  return null;
}

async function requestOptions(
  input: CeremonyInput,
  dependencies: CeremonyDependencies,
): Promise<PublicKeyCredentialCreationOptionsJSON | CeremonyResult> {
  const response = await dependencies.fetch("/auth/passkey/start", {
    method: "POST",
    headers: jsonHeaders,
    body: input.form,
  });
  const shared = await sharedFailure(response);
  if (shared !== null) return shared;
  if (response.status !== 200) return failed("server-error");
  const body = await readJson(response);
  const options = isRecord(body) ? body.options : undefined;
  return isCreationOptions(options) ? options : failed("server-error");
}

function finishUrl(returnPath: string | null): string {
  const base = "/auth/passkey/finish";
  return returnPath === null
    ? base
    : `${base}?return=${encodeURIComponent(returnPath)}`;
}

function reasonForError(error: unknown): CeremonyFailureReason {
  const name = isRecord(error) ? error.name : undefined;
  return name === "NotAllowedError" ? "prompt-closed" : "server-error";
}

function reasonForCode(code: unknown): CeremonyFailureReason {
  if (code === "verification_failed") return "prompt-closed";
  if (code === "attempt_expired" || code === "attempt_missing") {
    return "attempt-ended";
  }
  return "server-error";
}

async function finishResult(response: Response): Promise<CeremonyResult> {
  const shared = await sharedFailure(response);
  if (shared !== null) return shared;
  const body = await readJson(response);
  if (response.status === 200) {
    const redirectTo = isRecord(body) ? body.redirectTo : undefined;
    return typeof redirectTo === "string"
      ? { status: "signed-up", redirectTo }
      : failed("server-error");
  }
  if (response.status !== 400 || !isRecord(body)) return failed("server-error");
  return failed(reasonForCode(body.error));
}

async function ceremony(
  input: CeremonyInput,
  dependencies: CeremonyDependencies,
): Promise<CeremonyResult> {
  const options = await requestOptions(input, dependencies);
  if ("status" in options) return options;

  let registration: RegistrationResponseJSON;
  try {
    registration = await dependencies.startRegistration({
      optionsJSON: options,
    });
  } catch (error) {
    return failed(reasonForError(error));
  }

  const response = await dependencies.fetch(finishUrl(input.returnPath), {
    method: "POST",
    headers: { ...jsonHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({
      purpose: "sign-up",
      inviteCode: input.inviteCode,
      response: registration,
    }),
  });
  return await finishResult(response);
}

/** Runs the two requests and the browser's passkey prompt, and says how it ended. It never throws. */
export async function runCreateAccountCeremony(
  input: CeremonyInput,
  dependencies: CeremonyDependencies = defaultDependencies,
): Promise<CeremonyResult> {
  try {
    return await ceremony(input, dependencies);
  } catch {
    return failed("server-error");
  }
}
