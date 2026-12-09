/**
 * The text someone was typing into the capture field, kept in `localStorage` per person so a
 * dropped connection or an ended session never costs them a thought. Every function swallows
 * whatever storage throws (quota, blocked storage, a security error) and carries on without a
 * draft; nothing logs.
 */

const keyPrefix = "narrowleaf:capture-draft:";

/**
 * Set when Sign out starts, and for the rest of this document. A capture still in flight can fail
 * after the drafts were cleared, and its settle would write the text back onto a shared device.
 * Signing in again is a full navigation, so a new document starts with it unset.
 */
let signedOut = false;

/** Called as Sign out clears the drafts: from here on `writeCaptureDraft` writes nothing. */
export function stopWritingCaptureDrafts(): void {
  signedOut = true;
}

export function captureDraftKey(ownerId: string): string {
  return `${keyPrefix}${ownerId}`;
}

/** `localStorage`, or `null` when there is no `window` or reading it throws (private mode, blocked). */
export function browserStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readCaptureDraft(
  storage: Pick<Storage, "getItem">,
  ownerId: string,
): string {
  try {
    return storage.getItem(captureDraftKey(ownerId)) ?? "";
  } catch {
    return "";
  }
}

/** Saves the text, or removes the draft when there is none. */
export function writeCaptureDraft(
  storage: Pick<Storage, "setItem" | "removeItem">,
  ownerId: string,
  text: string,
): void {
  if (signedOut) return;
  try {
    if (text === "") storage.removeItem(captureDraftKey(ownerId));
    else storage.setItem(captureDraftKey(ownerId), text);
  } catch {
    // No draft is better than a broken capture field.
  }
}

export function clearCaptureDraft(
  storage: Pick<Storage, "removeItem">,
  ownerId: string,
): void {
  try {
    storage.removeItem(captureDraftKey(ownerId));
  } catch {
    // Nothing to clear if storage can't be reached.
  }
}

/** Every person's draft on this device, and nothing else. Signing out calls it. */
export function clearAllCaptureDrafts(
  storage: Pick<Storage, "length" | "key" | "removeItem">,
): void {
  try {
    // Collect first: removing while iterating shifts the indexes.
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(keyPrefix) === true) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // Nothing to clear if storage can't be reached.
  }
}
