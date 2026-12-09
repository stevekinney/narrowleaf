import { constantTimeEqual } from "@narrowleaf/storage/session-secret";

// documentation/decisions/0028-sign-up-needs-an-invite-code.md
export const inviteCodeErrorMessage =
  "That invite code isn't right. Check it and try again.";

async function digest(text: string): Promise<Uint8Array> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return new Uint8Array(hash);
}

/** Compares the trimmed submission with the secret in constant time. A missing or empty secret matches nothing. */
export async function inviteCodeMatches(
  submitted: string,
  environment: object,
): Promise<boolean> {
  const secret: unknown = Reflect.get(environment, "NARROWLEAF_INVITE_CODE");
  if (typeof secret !== "string" || secret === "") return false;
  const [expected, actual] = await Promise.all([
    digest(secret),
    digest(submitted.trim()),
  ]);
  return constantTimeEqual(expected, actual);
}
