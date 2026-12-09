/** The only place the Clarify copy is written; capture's copy reads wrongly on this page. */
export const emptyMessage = "Enter your next action.";

export const tooLongMessage = "Keep it under 500 characters.";

export const unavailableMessage = "Couldn’t save your next action. Try again.";

export const rateLimitedMessage = "Too many changes. Try again shortly.";

/** The copy for each `fieldErrors.title` code `clarifyCapture` returns. */
export function fieldErrorMessage(error: "empty" | "too-long"): string {
  return error === "empty" ? emptyMessage : tooLongMessage;
}
