import type { Task } from "@narrowleaf/domain/task";
import type { RefreshResult } from "./inbox-refresh.ts";

/** One read of an Inbox page and the version of the person's data it was read at. */
export type InboxSnapshot = {
  items: Task[];
  nextCursor: string | null;
  total: number;
  version: number;
  /** The `cursor` query this page was read with; `null` for the first page. */
  cursor: string | null;
  onLaterPage: boolean;
};

export function isTask(value: unknown): value is Task {
  if (typeof value !== "object" || value === null) return false;
  return (
    typeof Reflect.get(value, "id") === "string" &&
    typeof Reflect.get(value, "title") === "string" &&
    typeof Reflect.get(value, "createdAt") === "number" &&
    typeof Reflect.get(value, "version") === "number"
  );
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function toSnapshot(value: object): InboxSnapshot | null {
  const items: unknown = Reflect.get(value, "items");
  const nextCursor: unknown = Reflect.get(value, "nextCursor");
  const total: unknown = Reflect.get(value, "total");
  const version: unknown = Reflect.get(value, "version");
  const cursor: unknown = Reflect.get(value, "cursor");
  const onLaterPage: unknown = Reflect.get(value, "onLaterPage");
  if (!Array.isArray(items) || !items.every(isTask)) return null;
  if (!isNullableString(nextCursor) || !isNullableString(cursor)) return null;
  if (typeof total !== "number" || typeof version !== "number") return null;
  if (typeof onLaterPage !== "boolean") return null;
  return { items, nextCursor, total, version, cursor, onLaterPage };
}

export type ParsedRefresh = {
  result: RefreshResult;
  /** The page the read returned, when it returned one. */
  snapshot: InboxSnapshot | null;
};

/** Reads what the background read left in the fetcher; anything it doesn't recognize is `null`. */
export function parseRefreshData(value: unknown): ParsedRefresh | null {
  if (typeof value !== "object" || value === null) return null;
  const error: unknown = Reflect.get(value, "error");
  if (error === "session-ended") {
    return { result: { kind: "session-ended" }, snapshot: null };
  }
  if (error === "unavailable") {
    const seconds: unknown = Reflect.get(value, "retryAfterSeconds");
    const retryAfterSeconds = typeof seconds === "number" ? seconds : null;
    return {
      result: { kind: "unavailable", retryAfterSeconds },
      snapshot: null,
    };
  }
  const snapshot = toSnapshot(value);
  if (snapshot === null) return null;
  return { result: { kind: "data", version: snapshot.version }, snapshot };
}

/**
 * What to render: the loader's page, unless a background read of the same page has a greater
 * version. A late older read never wins, and neither does a read of a page the person left.
 */
export function chooseSnapshot(
  loaded: InboxSnapshot,
  fresher: InboxSnapshot | null,
): InboxSnapshot {
  if (fresher === null) return loaded;
  if (fresher.cursor !== loaded.cursor) return loaded;
  return fresher.version > loaded.version ? fresher : loaded;
}

export function sameItems(first: readonly Task[], second: readonly Task[]) {
  return (
    first.length === second.length &&
    first.every((task, index) => task.id === second[index]?.id)
  );
}

/** A page the loader would have redirected away from; a live read leaves the person where they are. */
export function isEmptyLaterPage(snapshot: InboxSnapshot): boolean {
  return snapshot.onLaterPage && snapshot.items.length === 0;
}

/**
 * What a finished background read means for the page the person is on: the page to stage, if it
 * can be used, and what to tell the refresh that asked. A page that can't be used leaves the known
 * version where it was, so the read repeats.
 */
export function interpretRefresh(
  parsed: ParsedRefresh,
  loaded: InboxSnapshot,
): { staged: InboxSnapshot | null; answer: RefreshResult } {
  const { snapshot, result } = parsed;
  if (snapshot === null) return { staged: null, answer: result };
  const emptied = isEmptyLaterPage(snapshot);
  if (snapshot.cursor === loaded.cursor && !emptied) {
    return { staged: snapshot, answer: result };
  }
  const version = emptied ? snapshot.version : loaded.version;
  return { staged: null, answer: { kind: "data", version } };
}

/** The newer of two staged pages. */
export function keepNewer(
  previous: InboxSnapshot | null,
  next: InboxSnapshot,
): InboxSnapshot {
  return previous !== null && previous.version >= next.version
    ? previous
    : next;
}

export const taskListSlot = "inbox-task-list";

/** Whether focus is on something inside the Inbox's task list, such as a row's checkbox. */
export function isWithinTaskList(element: Element | null): boolean {
  return element?.closest(`[data-slot="${taskListSlot}"]`) != null;
}
