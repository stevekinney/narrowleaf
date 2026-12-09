/** The only place the capture copy is written (documentation/steel-thread-contract.md, "Capturing"). */
export const emptyMessage = "Enter something to capture.";

export const tooLongMessage =
  "Keep it under 500 characters. You can add detail when you clarify it.";

export const failedMessage =
  "Couldn't save that. Your text is still here, so try again.";

export function capturedAnnouncement(title: string): string {
  return `Captured “${title}”.`;
}

/** The copy for each `fieldErrors.title` code `captureToInbox` returns. */
export function fieldErrorMessage(
  error: "empty" | "too-long" | "invalid-id",
): string {
  if (error === "empty") return emptyMessage;
  if (error === "too-long") return tooLongMessage;
  return failedMessage;
}
