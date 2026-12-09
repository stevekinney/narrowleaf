import type { RouterContextProvider } from "react-router";
import { data, redirect } from "react-router";
import { fieldErrorMessage } from "./capture/capture-messages.ts";
import { requestIdContext } from "./context.ts";
import { isDataRequest } from "./data-request.ts";
import { callDurableObject } from "./durable-object-call.ts";
import { ownerOrNull, requireOwner } from "./middleware/session.ts";
import { tooManyRequests, validationFailed } from "./responses.ts";

type CaptureTaskArguments = {
  context: Readonly<RouterContextProvider>;
  request: Request;
  form: FormData;
};

function textOf(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** What the Inbox action does for `intent=capture`; fetchers and plain forms get different shapes. */
export async function captureTask({
  context,
  request,
  form,
}: CaptureTaskArguments) {
  const id = textOf(form, "id");
  const title = textOf(form, "title");
  const dataRequest = isDataRequest(request);
  const owner = dataRequest
    ? ownerOrNull(context)
    : requireOwner(context, request);
  if (owner === null) return data({ error: "session-ended" }, { status: 401 });
  const result = await callDurableObject(
    // `async` so a union of results is awaited into one type, not inferred from the first.
    async () => await owner.ownerStore.captureToInbox(id, title),
    { requestId: context.get(requestIdContext) },
  );
  if ("task" in result) {
    return dataRequest
      ? data({ ok: true, task: result.task })
      : redirect("/inbox", 303);
  }
  if ("fieldErrors" in result) {
    return validationFailed(
      { title: fieldErrorMessage(result.fieldErrors.title) },
      { title },
    );
  }
  if (!dataRequest) throw tooManyRequests(context, result.retryAfterSeconds);
  return data(
    { error: "rate-limited", retryAfterSeconds: result.retryAfterSeconds },
    {
      status: 429,
      headers: { "Retry-After": String(result.retryAfterSeconds) },
    },
  );
}
