import { useSyncExternalStore } from "react";

type Announcement = { text: string; serial: number };

const emptyAnnouncement: Announcement = { text: "", serial: 0 };
const listeners = new Set<() => void>();
let current = emptyAnnouncement;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readCurrent(): Announcement {
  return current;
}

function readServer(): Announcement {
  return emptyAnnouncement;
}

/**
 * Only events and effects call this, in the browser, so nothing is shared between requests on the
 * server. The serial makes the same message twice be announced twice.
 */
function announce(message: string): void {
  current = { text: message, serial: current.serial + 1 };
  for (const listener of listeners) listener();
}

/** The page's one `role="status"` region (documentation/decisions/0024-accessibility-target-and-checks.md). */
export function StatusRegion() {
  const { text, serial } = useSyncExternalStore(
    subscribe,
    readCurrent,
    readServer,
  );
  return (
    <p role="status" className="sr-only">
      <span key={serial}>{text}</span>
    </p>
  );
}

export function useAnnounce(): (message: string) => void {
  return announce;
}
