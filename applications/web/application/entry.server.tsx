import { isbot } from "isbot";
import { renderToReadableStream } from "react-dom/server";
import type { EntryContext, HandleErrorFunction } from "react-router";
import { ServerRouter } from "react-router";
import { requestIdContext } from "./library/context.ts";
import { log } from "./library/log.ts";
import { deriveRequestId } from "./library/request-log.ts";

function requestIdFor(
  request: Request,
  context: Parameters<HandleErrorFunction>[1]["context"],
): string {
  try {
    return context.get(requestIdContext);
  } catch {
    return deriveRequestId(request);
  }
}

export const handleError: HandleErrorFunction = (
  error,
  { request, context },
) => {
  if (request.signal.aborted) return;
  log("request_failed", {
    requestId: requestIdFor(request, context),
    status: 500,
    message: error instanceof Error ? error.message : String(error),
  });
};

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
) {
  let shellRendered = false;
  const userAgent = request.headers.get("user-agent");

  const body = await renderToReadableStream(
    <ServerRouter context={routerContext} url={request.url} />,
    {
      onError(error: unknown) {
        responseStatusCode = 500;
        // Log streaming rendering errors from before the shell rendered.
        if (shellRendered) console.error(error);
      },
    },
  );
  shellRendered = true;

  // Wait for all content to load for crawlers, so they get the complete document.
  if (userAgent && isbot(userAgent)) await body.allReady;

  responseHeaders.set("Content-Type", "text/html");
  return new Response(body, {
    headers: responseHeaders,
    status: responseStatusCode,
  });
}
