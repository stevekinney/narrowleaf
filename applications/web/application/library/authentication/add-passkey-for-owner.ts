import type { NewPasskey } from "@narrowleaf/storage/owner-store";
import { callDurableObject } from "../durable-object-call.ts";

/** The two calls into the person's own object that adding a passkey needs. */
export type PasskeyOwnerStore = {
  getPasskey(credentialId: string): Promise<unknown>;
  addPasskey(passkey: NewPasskey): Promise<void>;
};

/** The two calls into the `Directory` that adding a passkey needs. */
export type PasskeyDirectory = {
  linkIdentity(
    provider: string,
    subject: string,
    userId: string,
  ): Promise<{ ok: true } | { error: "identity_taken" }>;
  unlinkIdentity(
    provider: string,
    subject: string,
    userId: string,
  ): Promise<void>;
};

type AddPasskeyInput = {
  ownerStore: PasskeyOwnerStore;
  directory: PasskeyDirectory;
  ownerId: string;
  passkey: NewPasskey;
  requestId: string;
};

/** Best effort: whatever goes wrong here is not worth hiding the failure that led to it. */
async function attemptQuietly<Result>(
  operation: () => Promise<Result>,
  requestId: string,
): Promise<{ done: true; value: Result } | { done: false }> {
  try {
    return {
      done: true,
      value: await callDurableObject(operation, { requestId }),
    };
  } catch {
    return { done: false };
  }
}

/**
 * The credential is linked in the `Directory` before its row is written, so a row the person can
 * see (and the last-passkey rule counts) can always sign in. A failure in between leaves at worst
 * a link with no row, which sign-in refuses because it looks the passkey up in the person's own
 * object. When the insert fails or times out, the link is taken back out only once a read says the
 * row is absent: a commit whose answer was lost keeps its link, so the passkey works.
 *
 * Returns `"taken"` (nothing written) when the credential belongs to someone else, and throws
 * when the write failed and the row is not there.
 */
export async function addPasskeyForOwner(
  input: AddPasskeyInput,
): Promise<"added" | "taken"> {
  const { ownerStore, directory, ownerId, passkey, requestId } = input;
  const credentialId = passkey.credentialId;
  const unlink = async () => {
    await directory.unlinkIdentity("passkey", credentialId, ownerId);
  };
  let linked;
  try {
    linked = await callDurableObject(
      async () =>
        await directory.linkIdentity("passkey", credentialId, ownerId),
      { requestId },
    );
  } catch (error) {
    // No row exists yet, so a link that committed unseen is safe to take back out.
    await attemptQuietly(unlink, requestId);
    throw error;
  }
  if ("error" in linked) return "taken";
  try {
    await callDurableObject(
      async () => {
        await ownerStore.addPasskey(passkey);
      },
      { requestId },
    );
    return "added";
  } catch (error) {
    const stored = await attemptQuietly(
      async () => await ownerStore.getPasskey(credentialId),
      requestId,
    );
    // The commit went through and only its answer was lost: the passkey is there and linked.
    if (stored.done && stored.value !== null) return "added";
    if (stored.done) await attemptQuietly(unlink, requestId);
    throw error;
  }
}
