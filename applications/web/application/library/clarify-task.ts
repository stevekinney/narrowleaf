import type { RouterContextProvider } from "react-router";
import { data, redirect } from "react-router";
import { fieldErrorMessage } from "./clarify-messages.ts";
import { requestIdContext } from "./context.ts";
import { isDataRequest } from "./data-request.ts";
import { callDurableObject } from "./durable-object-call.ts";
import { ownerOrNull, requireOwner } from "./middleware/session.ts";
import { notFound, validationFailed } from "./responses.ts";
import { shortRequestId } from "./short-request-id.ts";

type Context = Readonly<RouterContextProvider>;

type ClarifyTaskArguments = {
  context: Context;
  request: Request;
  form: FormData;
  /** From the URL, and only ever a candidate: the store decides whether it is this person's. */
  sourceId: string;
};

/** What a failed save sends back: the wording, so the form can show it again, and the request. */
type Retained = {
  title: string;
  requestId: string;
  retryAfterSeconds?: number;
};

function textOf(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function retryHeaders(retryAfterSeconds: number | undefined) {
  return retryAfterSeconds === undefined
    ? undefined
    : { "Retry-After": String(retryAfterSeconds) };
}

function retained(
  error: "unavailable" | "rate-limited",
  status: 503 | 429,
  { title, requestId, retryAfterSeconds }: Retained,
) {
  const headers = retryHeaders(retryAfterSeconds);
  return data(
    {
      error,
      values: { title },
      requestId: shortRequestId(requestId),
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    },
    headers === undefined ? { status } : { status, headers },
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** What `callDurableObject` throws for a 503: `data({ requestId }, { status, headers })`. */
function unavailableDetails(
  error: unknown,
): { requestId: string; retryAfterSeconds?: number } | null {
  if (!isRecord(error) || error["type"] !== "DataWithResponseInit") return null;
  const init = error["init"];
  if (!isRecord(init) || init["status"] !== 503) return null;
  const body = error["data"];
  const requestId = isRecord(body) ? body["requestId"] : undefined;
  const headers = init["headers"];
  const header = isRecord(headers) ? headers["Retry-After"] : undefined;
  const seconds = typeof header === "string" ? Number(header) : Number.NaN;
  return {
    requestId: typeof requestId === "string" ? requestId : "",
    ...(Number.isFinite(seconds) ? { retryAfterSeconds: seconds } : {}),
  };
}

function unavailableFrom(error: unknown, title: string) {
  const details = unavailableDetails(error);
  return details === null
    ? null
    : retained("unavailable", 503, { title, ...details });
}

/** A 404 from the store: a capture finished elsewhere sends a plain form back to the Inbox. */
function missingSource(
  context: Context,
  { dataRequest, completed }: { dataRequest: boolean; completed: boolean },
) {
  if (dataRequest) return data({ error: "not-found" }, { status: 404 });
  if (completed) return redirect("/inbox", 303);
  throw notFound(context);
}

/**
 * What the Clarify action does. Every success is a redirect to the Inbox, and a repeat is a
 * success. A 503 or a 429 re-renders the form with the person's wording, for a plain form and a
 * fetcher alike (documentation/decisions/0035-preserve-clarify-drafts-and-structure-mcp-errors.md);
 * any other failure goes to the error page.
 */
export async function clarifyTask({
  context,
  request,
  form,
  sourceId,
}: ClarifyTaskArguments) {
  const title = textOf(form, "title");
  const dataRequest = isDataRequest(request);
  const owner = dataRequest
    ? ownerOrNull(context)
    : requireOwner(context, request);
  if (owner === null) return data({ error: "session-ended" }, { status: 401 });
  const requestId = context.get(requestIdContext);
  let result;
  try {
    result = await callDurableObject(
      // `async` so a union of results is awaited into one type, not inferred from the first.
      async () => await owner.user.clarifyCapture(sourceId, title),
      { requestId },
    );
  } catch (error) {
    const unavailable = unavailableFrom(error, title);
    if (unavailable === null) throw error;
    return unavailable;
  }
  if ("action" in result) return redirect("/inbox", 303);
  if ("fieldErrors" in result) {
    return validationFailed(
      { title: fieldErrorMessage(result.fieldErrors.title) },
      { title },
    );
  }
  if (result.status === 404) {
    return missingSource(context, {
      dataRequest,
      completed: result.sourceCompleted,
    });
  }
  return retained("rate-limited", 429, {
    title,
    requestId,
    retryAfterSeconds: result.retryAfterSeconds,
  });
}
