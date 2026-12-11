import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useFetcher } from "react-router";
import {
  createInboxRefresh,
  type InboxRefresh,
  type RefreshResult,
} from "./inbox-refresh.ts";
import { openInboxSocket, type InboxSocket } from "./inbox-socket.ts";
import {
  chooseSnapshot,
  interpretRefresh,
  isWithinTaskList,
  keepNewer,
  parseRefreshData,
  sameItems,
  type InboxSnapshot,
} from "./live-inbox.ts";
import { publishLiveInboxTotal } from "./live-inbox-total.ts";
import { liveRefreshParameter } from "./live-refresh.ts";
import {
  captureScrollAnchor,
  restoreScrollAnchor,
  type ScrollAnchor,
} from "./scroll-anchor.ts";
import { useConnectionState } from "./connection-state.ts";
import { useAnnounce } from "./status-announcement.tsx";

export const refreshFailedMessage = "Couldn’t update Inbox. Try again.";
export const inboxUpdatedMessage = "Inbox updated";

const fetcherKey = "inbox-live-refresh";

function socketAddress(): string {
  const url = new URL("/inbox/updates", window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

function readAddress(cursor: string | null): string {
  const query = new URLSearchParams();
  if (cursor !== null) query.set("cursor", cursor);
  query.set(liveRefreshParameter, "1");
  return `/inbox?${query.toString()}`;
}

/** Whether focus is on a task row, now and after each focus change. */
function useFocusInTaskList(): boolean {
  const [inside, setInside] = useState(false);
  useEffect(() => {
    const settle = () => {
      // During `focusout` the next element isn't focused yet, so look after it has settled.
      setTimeout(() => {
        setInside(isWithinTaskList(document.activeElement));
      }, 0);
    };
    document.addEventListener("focusin", settle);
    document.addEventListener("focusout", settle);
    return () => {
      document.removeEventListener("focusin", settle);
      document.removeEventListener("focusout", settle);
    };
  }, []);
  return inside;
}

type Waiting = { resolve: (result: RefreshResult) => void };

type Latest = {
  loaded: InboxSnapshot;
  load: (address: string) => void;
  markSessionEnded: () => void;
  announce: (message: string) => void;
};

/**
 * The controller that decides when to read, and the one socket that tells it the version moved.
 * Both live exactly as long as the page is open and its session hasn't ended.
 */
function useRefreshController(options: {
  sessionEnded: boolean;
  latest: RefObject<Latest>;
  waiting: RefObject<Waiting | null>;
  setFailed: (failed: boolean) => void;
}): RefObject<InboxRefresh | null> {
  const { sessionEnded, latest, waiting, setFailed } = options;
  const refresh = useRef<InboxRefresh | null>(null);
  useEffect(() => {
    if (sessionEnded) return;
    const socketHolder: { current: InboxSocket | null } = { current: null };
    const controller = createInboxRefresh({
      renderedVersion: latest.current.loaded.version,
      read: () =>
        new Promise<RefreshResult>((resolve) => {
          waiting.current = { resolve };
          latest.current.load(readAddress(latest.current.loaded.cursor));
        }),
      onFailureChange: (next) => {
        setFailed(next);
        if (next) latest.current.announce(refreshFailedMessage);
      },
      onSessionEnded: () => {
        latest.current.markSessionEnded();
        socketHolder.current?.close();
      },
    });
    const socket = openInboxSocket({
      url: socketAddress(),
      onVersion: controller.notify,
      onSessionEnded: controller.check,
      // A refused handshake says nothing about why. Reading the Inbox does: it answers that the
      // session ended, or that it's fine and the socket should just try again.
      onHandshakeFailed: () => {
        if (navigator.onLine) controller.check();
      },
    });
    socketHolder.current = socket;
    refresh.current = controller;
    const resume = () => {
      socket.resume();
    };
    window.addEventListener("online", resume);
    return () => {
      window.removeEventListener("online", resume);
      controller.stop();
      socket.close();
      refresh.current = null;
    };
  }, [sessionEnded, latest, waiting, setFailed]);
  return refresh;
}

/** A page the fetcher left behind, or came back with after a save, counts like one it was asked for. */
function useFetcherResults(options: {
  fetcher: { state: string; data: unknown };
  latest: RefObject<Latest>;
  waiting: RefObject<Waiting | null>;
  stage: (snapshot: InboxSnapshot) => void;
}): void {
  const { fetcher, latest, waiting, stage } = options;
  useEffect(() => {
    if (fetcher.state !== "idle" || fetcher.data === undefined) return;
    const parsed = parseRefreshData(fetcher.data);
    if (parsed === null) return;
    const asked = waiting.current;
    waiting.current = null;
    const { staged, answer } = interpretRefresh(parsed, latest.current.loaded);
    if (staged !== null) stage(staged);
    if (asked !== null) asked.resolve(answer);
    else if (answer.kind === "session-ended") latest.current.markSessionEnded();
  }, [fetcher.state, fetcher.data, latest, waiting, stage]);
}

/**
 * Keeps the open Inbox current while someone captures from another client: one socket for this
 * mounted page hears that the version moved, and a background read of the same route fetches the
 * page (documentation/decisions/0036-refresh-the-open-inbox-after-remote-capture.md). The read goes
 * through a fetcher of its own, so a failure never reaches the route's error boundary and the
 * capture form, which belongs to the loader's data, is never touched.
 *
 * Returns the page to render. A result that would move rows someone is working in waits until
 * focus leaves the list.
 */
export function useInboxRefresh(loaded: InboxSnapshot): {
  snapshot: InboxSnapshot;
  failed: boolean;
  retry: () => void;
} {
  const fetcher = useFetcher({ key: fetcherKey });
  const { sessionEnded, markSessionEnded } = useConnectionState();
  const announce = useAnnounce();
  const [fetched, setFetched] = useState<InboxSnapshot | null>(null);
  const [applied, setApplied] = useState<InboxSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const focusInList = useFocusInTaskList();
  const waiting = useRef<Waiting | null>(null);
  const anchor = useRef<ScrollAnchor | null>(null);
  const load = (address: string) => {
    void fetcher.load(address);
  };
  const latest = useRef<Latest>({ loaded, load, markSessionEnded, announce });
  latest.current = { loaded, load, markSessionEnded, announce };

  const rendered = chooseSnapshot(loaded, applied);
  const newest = chooseSnapshot(loaded, fetched);

  // The page the person is on changed: a result for another page is no longer about this one.
  useEffect(() => {
    setFetched(null);
    setApplied(null);
  }, [loaded.cursor]);

  const refresh = useRefreshController({
    sessionEnded,
    latest,
    waiting,
    setFailed,
  });
  const stage = useCallback((page: InboxSnapshot) => {
    setFetched((previous) => keepNewer(previous, page));
  }, []);
  useFetcherResults({ fetcher, latest, waiting, stage });

  useEffect(() => {
    refresh.current?.setKnownVersion(newest.version);
  }, [newest.version, refresh]);

  // Applies a fetched page unless focus is on a task row, and again once it leaves.
  useEffect(() => {
    if (fetched === null || fetched.version <= rendered.version) return;
    if (fetched.cursor !== loaded.cursor) return;
    if (focusInList || isWithinTaskList(document.activeElement)) return;
    anchor.current = captureScrollAnchor();
    setApplied(fetched);
    publishLiveInboxTotal({ version: fetched.version, total: fetched.total });
    if (!sameItems(rendered.items, fetched.items)) {
      latest.current.announce(inboxUpdatedMessage);
    }
  }, [fetched, focusInList, rendered.version, loaded.cursor]);

  useLayoutEffect(() => {
    if (anchor.current === null) return;
    restoreScrollAnchor(anchor.current);
    anchor.current = null;
  }, [applied]);

  return {
    snapshot: rendered,
    failed,
    retry: () => {
      refresh.current?.retry();
    },
  };
}
