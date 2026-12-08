import { log } from "./log.ts";

export function deriveRequestId(request: Request): string {
  return request.headers.get("cf-ray") ?? crypto.randomUUID();
}

export async function logRequest(
  request: Request,
  handle: () => Promise<Response>,
): Promise<Response> {
  const fields = {
    requestId: deriveRequestId(request),
    method: request.method,
    path: new URL(request.url).pathname,
  };
  try {
    const response = await handle();
    log("request_finished", { ...fields, status: response.status });
    return response;
  } catch (error) {
    log("request_finished", { ...fields, status: 500 });
    throw error;
  }
}
