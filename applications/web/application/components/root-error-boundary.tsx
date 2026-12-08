import {
  isRouteErrorResponse,
  useRouteError,
  useRouteLoaderData,
} from "react-router";
import type { ErrorStatus } from "../library/error-page-content.ts";
import { ErrorPage } from "./error-page.tsx";

export function hasRequestId(value: unknown): value is { requestId: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "requestId" in value &&
    typeof value.requestId === "string"
  );
}

function pageStatus(status: number): ErrorStatus {
  if (status === 403 || status === 404 || status === 429 || status === 503) {
    return status;
  }
  return 500;
}

export function RootErrorBoundary() {
  const error = useRouteError();
  const rootData = useRouteLoaderData<{ requestId?: string }>("root");
  const isResponse = isRouteErrorResponse(error);
  const status = isResponse ? pageStatus(error.status) : 500;
  const requestId =
    isResponse && hasRequestId(error.data)
      ? error.data.requestId
      : rootData?.requestId;
  return <ErrorPage status={status} requestId={requestId} />;
}
