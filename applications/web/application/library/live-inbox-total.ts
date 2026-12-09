import { useSyncExternalStore } from "react";

type LiveTotal = { version: number; total: number };

let current: LiveTotal | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readCurrent(): LiveTotal | null {
  return current;
}

function readServer(): LiveTotal | null {
  return null;
}

/**
 * The Inbox count a live refresh found, for the header's badge, which belongs to a layout whose
 * own loader hasn't run again. Only events and effects call this, in the browser.
 */
export function publishLiveInboxTotal(next: LiveTotal | null): void {
  current = next;
  for (const listener of listeners) listener();
}

/** The layout's count, unless a live refresh read a newer version than the layout did. */
export function useInboxTotalForBadge(layout: LiveTotal): number {
  const live = useSyncExternalStore(subscribe, readCurrent, readServer);
  return live !== null && live.version > layout.version
    ? live.total
    : layout.total;
}
