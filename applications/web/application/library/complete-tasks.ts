import type { OwnerStore } from "@narrowleaf/storage/owner-store";
import type { RouterContextProvider } from "react-router";
import { data, redirect } from "react-router";
import { requestIdContext } from "./context.ts";
import { isDataRequest } from "./data-request.ts";
import { callDurableObject } from "./durable-object-call.ts";
import { ownerOrNull, requireOwner } from "./middleware/session.ts";
import { tooManyRequests } from "./responses.ts";

type Context = Readonly<RouterContextProvider>;
type Store = DurableObjectStub<OwnerStore>;

/** A document submit completes this many ids and ignores the rest. */
const documentIdLimit = 100;

function completeOne(context: Context, ownerStore: Store, id: string) {
  return callDurableObject(
    // `async` so a union of results is awaited into one type, not inferred from the first.
    async () => await ownerStore.completeTask(id),
    { requestId: context.get(requestIdContext) },
  );
}

/**
 * What a fetcher's submit gets: every outcome is returned, never thrown, so the row can show it.
 * A 500 or 503 from the call still throws, and `clientAction` turns it into data.
 */
export async function completeTaskForFetcher(
  context: Context,
  ownerStore: Store,
  id: string,
) {
  const result = await completeOne(context, ownerStore, id);
  if ("task" in result) {
    return data({
      ok: true,
      task: result.task,
      alreadyDone: result.alreadyDone,
    });
  }
  if (result.status === 404)
    return data({ error: "not-found" }, { status: 404 });
  return data(
    { error: "rate-limited", retryAfterSeconds: result.retryAfterSeconds },
    {
      status: 429,
      headers: { "Retry-After": String(result.retryAfterSeconds) },
    },
  );
}

/**
 * What a plain form post gets: the first 100 distinct ids, one after another, each its own
 * transaction. An id that is a 404 is skipped; at a 429 the loop stops and the person sees the
 * 429 page, with what was completed before it kept. A 500 or 503 stops the loop the same way.
 */
export async function completeTasksForDocument(
  context: Context,
  ownerStore: Store,
  ids: readonly string[],
): Promise<void> {
  const distinct = [...new Set(ids)].slice(0, documentIdLimit);
  for (const id of distinct) {
    const result = await completeOne(context, ownerStore, id);
    if ("status" in result && result.status === 429) {
      throw tooManyRequests(context, result.retryAfterSeconds);
    }
  }
}

type CompleteFromFormArguments = {
  context: Context;
  request: Request;
  form: FormData;
};

/** What the Inbox action does for `intent=complete`; fetchers and plain forms get different shapes. */
export async function completeFromForm({
  context,
  request,
  form,
}: CompleteFromFormArguments) {
  const ids = form
    .getAll("id")
    .filter((value): value is string => typeof value === "string");
  if (!isDataRequest(request)) {
    const { ownerStore } = requireOwner(context, request);
    await completeTasksForDocument(context, ownerStore, ids);
    const url = new URL(request.url);
    return redirect(url.pathname + url.search, 303);
  }
  const owner = ownerOrNull(context);
  if (owner === null) return data({ error: "session-ended" }, { status: 401 });
  const [id] = ids;
  if (ids.length !== 1 || id === undefined) {
    return data({ error: "invalid" }, { status: 422 });
  }
  return completeTaskForFetcher(context, owner.ownerStore, id);
}
