import { useSyncExternalStore } from "react";

type ConnectionState = { offline: boolean; sessionEnded: boolean };

/** Also the server snapshot, so the server HTML and the first client render agree. */
const initialState: ConnectionState = { offline: false, sessionEnded: false };

let state = initialState;
const listeners = new Set<() => void>();

function update(next: Partial<ConnectionState>): void {
  const merged = { ...state, ...next };
  const unchanged =
    merged.offline === state.offline &&
    merged.sessionEnded === state.sessionEnded;
  if (unchanged) return;
  state = merged;
  for (const listener of listeners) listener();
}

function goOffline(): void {
  update({ offline: true });
}

function goOnline(): void {
  update({ offline: false });
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    update({ offline: !navigator.onLine });
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    }
  };
}

function readState(): ConnectionState {
  return state;
}

function readServerState(): ConnectionState {
  return initialState;
}

/** Never goes back to false: it lasts until the page is loaded again, which signing in again does. */
function markSessionEnded(): void {
  update({ sessionEnded: true });
}

/**
 * Whether the browser is offline and whether the session ended, shared by everything on the
 * page. There's no service worker: offline is a banner
 * (documentation/decisions/0030-no-service-worker-yet.md).
 */
export function useConnectionState(): ConnectionState & {
  markSessionEnded: () => void;
} {
  const { offline, sessionEnded } = useSyncExternalStore(
    subscribe,
    readState,
    readServerState,
  );
  return { offline, sessionEnded, markSessionEnded };
}
