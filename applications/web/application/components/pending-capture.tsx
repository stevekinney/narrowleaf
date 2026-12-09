import type { PendingCaptureValue } from "../library/capture/pending-capture.ts";
import { PendingTaskRow } from "./pending-task-row.tsx";

/** The row for the capture in flight, or nothing. */
export function PendingCapture({
  capture,
}: {
  capture: PendingCaptureValue | null;
}) {
  if (capture === null) return null;
  return <PendingTaskRow id={capture.id} title={capture.title} />;
}
