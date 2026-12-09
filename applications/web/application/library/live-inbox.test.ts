import type { Task } from "@narrowleaf/domain/task";
import { data } from "react-router";
import { expect, test } from "vitest";
import {
  chooseSnapshot,
  interpretRefresh,
  isEmptyLaterPage,
  keepNewer,
  parseRefreshData,
  sameItems,
  type InboxSnapshot,
} from "./live-inbox.ts";
import { sessionEndedData, unavailableData } from "./live-refresh.ts";

function task(id: string): Task {
  return {
    id,
    title: id,
    status: "inbox",
    createdAt: 1,
    completedAt: null,
    version: 1,
  };
}

function snapshot(overrides: Partial<InboxSnapshot> = {}): InboxSnapshot {
  return {
    items: [task("a")],
    nextCursor: null,
    total: 1,
    version: 5,
    cursor: null,
    onLaterPage: false,
    ...overrides,
  };
}

test("a newer read of the same page wins; an older or equal one never does", () => {
  const loaded = snapshot({ version: 5 });
  expect(chooseSnapshot(loaded, snapshot({ version: 6 })).version).toBe(6);
  expect(chooseSnapshot(loaded, snapshot({ version: 5 }))).toBe(loaded);
  expect(chooseSnapshot(loaded, snapshot({ version: 4 }))).toBe(loaded);
  expect(chooseSnapshot(loaded, null)).toBe(loaded);
});

test("a read of a page the person left never wins", () => {
  const loaded = snapshot({ cursor: "second" });
  expect(chooseSnapshot(loaded, snapshot({ version: 9, cursor: null }))).toBe(
    loaded,
  );
});

test("rows are the same when their ids match in order", () => {
  expect(sameItems([task("a"), task("b")], [task("a"), task("b")])).toBe(true);
  expect(sameItems([task("a"), task("b")], [task("b"), task("a")])).toBe(false);
  expect(sameItems([task("a")], [task("a"), task("b")])).toBe(false);
});

test("only a later page with no rows counts as emptied", () => {
  expect(isEmptyLaterPage(snapshot({ items: [], onLaterPage: true }))).toBe(
    true,
  );
  expect(isEmptyLaterPage(snapshot({ items: [], onLaterPage: false }))).toBe(
    false,
  );
  expect(isEmptyLaterPage(snapshot({ onLaterPage: true }))).toBe(false);
});

test("a page parses into a snapshot and a data result", () => {
  const parsed = parseRefreshData(snapshot({ version: 8 }));
  expect(parsed?.result).toEqual({ kind: "data", version: 8 });
  expect(parsed?.snapshot?.items).toHaveLength(1);
});

test("the two failures parse, and a retry hint is kept only when it is a number", () => {
  expect(parseRefreshData({ error: "session-ended" })?.result).toEqual({
    kind: "session-ended",
  });
  expect(
    parseRefreshData({ error: "unavailable", retryAfterSeconds: 7 })?.result,
  ).toEqual({ kind: "unavailable", retryAfterSeconds: 7 });
  expect(
    parseRefreshData({ error: "unavailable", retryAfterSeconds: "7" })?.result,
  ).toEqual({ kind: "unavailable", retryAfterSeconds: null });
});

test.each([
  undefined,
  null,
  "text",
  {},
  { items: "no" },
  { ...snapshot(), items: [{ id: 1 }] },
  { ...snapshot(), version: "5" },
  { ...snapshot(), onLaterPage: "no" },
])("anything else is not a page: %j", (value) => {
  expect(parseRefreshData(value)).toBeNull();
});

test("a signed-out background read is a 401 as data, never a redirect", () => {
  const result = sessionEndedData();
  expect(result.init?.status).toBe(401);
  expect(result.data).toEqual({ error: "session-ended" });
});

test("a classified 5xx becomes unavailable data and keeps Retry-After", () => {
  const thrown = new Response(null, {
    status: 503,
    headers: { "Retry-After": "12" },
  });
  const result = unavailableData(thrown);
  expect(result.data).toEqual({ error: "unavailable", retryAfterSeconds: 12 });
  expect(result.init?.status).toBe(503);
});

test("a thrown data() response is read the same way, and no hint becomes null", () => {
  const withHint = unavailableData(
    data(null, { status: 503, headers: { "Retry-After": "3" } }),
  );
  expect(withHint.data).toEqual({
    error: "unavailable",
    retryAfterSeconds: 3,
  });
  const without = unavailableData(data(null, { status: 500 }));
  expect(without.data).toEqual({
    error: "unavailable",
    retryAfterSeconds: null,
  });
});

test("a 4xx or an unknown error is rethrown, so a real fault is never hidden", () => {
  const notFound = new Response(null, { status: 404 });
  expect(() => unavailableData(notFound)).toThrow();
  const boom = new Error("boom");
  expect(() => unavailableData(boom)).toThrow(boom);
});

test("a read of this page is staged, and a read of another page or an emptied one is not", () => {
  const loaded = snapshot({ cursor: "second", version: 5 });
  const here = snapshot({ cursor: "second", version: 7 });
  const staged = interpretRefresh(
    { result: { kind: "data", version: 7 }, snapshot: here },
    loaded,
  );
  expect(staged).toEqual({
    staged: here,
    answer: { kind: "data", version: 7 },
  });

  const elsewhere = snapshot({ cursor: null, version: 9 });
  expect(
    interpretRefresh(
      { result: { kind: "data", version: 9 }, snapshot: elsewhere },
      loaded,
    ),
  ).toEqual({ staged: null, answer: { kind: "data", version: 5 } });

  const emptied = snapshot({
    cursor: "second",
    items: [],
    onLaterPage: true,
    version: 8,
  });
  expect(
    interpretRefresh(
      { result: { kind: "data", version: 8 }, snapshot: emptied },
      loaded,
    ),
  ).toEqual({ staged: null, answer: { kind: "data", version: 8 } });
});

test("a failure is passed on and stages nothing", () => {
  const answer = { kind: "unavailable", retryAfterSeconds: 4 } as const;
  expect(
    interpretRefresh({ result: answer, snapshot: null }, snapshot()),
  ).toEqual({ staged: null, answer });
});

test("the newer staged page is kept", () => {
  const older = snapshot({ version: 6 });
  const newer = snapshot({ version: 7 });
  expect(keepNewer(null, older)).toBe(older);
  expect(keepNewer(older, newer)).toBe(newer);
  expect(keepNewer(newer, older)).toBe(newer);
});
