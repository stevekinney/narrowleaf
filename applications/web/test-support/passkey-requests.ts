import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect } from "vitest";
import type { VerifiedIdentity } from "../application/library/authentication/provider.ts";
import { passkeyProvider } from "../application/library/authentication/providers/passkey.ts";
import { environmentWith } from "./environment-with.ts";
import { testContext } from "./signed-in-person.ts";

export const origin = "http://example.com";

let nextAddress = 1;
/** A client address no other test uses, so tests never share a rate-limit key. */
export function address(): string {
  nextAddress += 1;
  return `203.0.113.${String(nextAddress)}`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function bodyOf(response: Response): Promise<unknown> {
  const body: unknown = await response.json();
  return body;
}

export function directory() {
  return environment.DIRECTORY.getByName("directory");
}

export function countRows(table: string): Promise<number> {
  return runInDurableObject(
    directory(),
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>(`SELECT COUNT(*) AS total FROM ${table}`)
        .one().total,
  );
}

export function attemptRow(attemptId: string) {
  return runInDurableObject(directory(), (_instance, state) =>
    state.storage.sql
      .exec<{
        purpose: string;
        challenge: string;
        details: string;
        finish_tries: number;
      }>(
        "SELECT purpose, challenge, details, finish_tries FROM sign_in_attempts WHERE id = ?",
        attemptId,
      )
      .one(),
  );
}

export function setAttemptColumn(
  attemptId: string,
  column: "expires_at" | "finish_tries",
  value: number,
) {
  return runInDurableObject(directory(), (_instance, state) => {
    state.storage.sql.exec(
      `UPDATE sign_in_attempts SET ${column} = ? WHERE id = ?`,
      value,
      attemptId,
    );
  });
}

/** A `POST /auth/passkey/start` as the browser sends it: form data. */
export function startRequest(
  fields: Record<string, string | File>,
  clientAddress = address(),
): Request {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return new Request(`${origin}/auth/passkey/start`, {
    method: "POST",
    headers: { Origin: origin, "cf-connecting-ip": clientAddress },
    body: form,
  });
}

/** A `POST /auth/passkey/finish` as the browser sends it: JSON, unless `body` is already text. */
export function finishRequest(
  body: unknown,
  options: { cookie?: string; clientAddress?: string } = {},
): Request {
  const headers: Record<string, string> = {
    Origin: origin,
    Accept: "application/json",
    "Content-Type": "application/json",
    "cf-connecting-ip": options.clientAddress ?? address(),
  };
  if (options.cookie !== undefined) headers.Cookie = options.cookie;
  return new Request(`${origin}/auth/passkey/finish`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export const inviteCode = "narrowleaf-vitest";

export const defaultBody = { purpose: "sign-up", inviteCode, response: {} };

export const signUpFields = {
  purpose: "sign-up",
  displayName: "Alex",
  inviteCode,
  timeZone: "Europe/Paris",
};

/** The passkey provider on a test environment whose invite code is `narrowleaf-vitest`, unless overridden. */
export function provider(overrides: Record<string, unknown> = {}) {
  const context = testContext(
    environmentWith({ NARROWLEAF_INVITE_CODE: inviteCode, ...overrides }),
  );
  return {
    start: (request: Request) => passkeyProvider.start(request, context),
    finish: (request: Request) => passkeyProvider.finish(request, context),
  };
}

/** A good sign-up `start`: the attempt, the `Cookie` header for the follow-up `finish` and the options. */
export async function startedSignUp(fields = signUpFields) {
  const response = await provider().start(startRequest(fields));
  expect(response.status).toBe(200);
  const cookie = (response.headers.get("Set-Cookie") ?? "").split(";")[0] ?? "";
  const body = await bodyOf(response);
  const options: unknown = isRecord(body) ? body.options : undefined;
  return { attemptId: cookie.split("=")[1] ?? "", cookie, options };
}

export function challengeOf(options: unknown): string {
  if (isRecord(options) && typeof options.challenge === "string") {
    return options.challenge;
  }
  throw new Error("no challenge");
}

export async function expectFailure(
  response: Response,
  status: number,
  error: string,
): Promise<void> {
  expect(response.status).toBe(status);
  expect(await bodyOf(response)).toMatchObject({ error });
}

/** A `finish` that must answer with a failure, which is a `Response` rather than an identity. */
export function failureOf(result: VerifiedIdentity | Response): Response {
  if (result instanceof Response) return result;
  throw new Error("expected a failure Response, got an identity");
}

/** The passkey rows in one person's `OwnerStore`. */
export function passkeysOf(userId: string) {
  return runInDurableObject(
    environment.OWNER_STORE.getByName(userId),
    (_instance, state) =>
      state.storage.sql
        .exec<{
          credential_id: string;
          aaguid: string;
          name: string;
          transports: string;
          last_used_at: number | null;
        }>(
          "SELECT credential_id, aaguid, name, transports, last_used_at FROM passkeys",
        )
        .toArray(),
  );
}
