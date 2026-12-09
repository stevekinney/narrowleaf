import {
  emptyMessage,
  rateLimitedMessage,
  tooLongMessage,
  unavailableMessage,
} from "./clarify-messages.ts";

/**
 * What the Clarify page shows for the last answer from the server: a validation message on the
 * field, a failure with `Try again`, or one of two answers that move the person elsewhere.
 */
export type ClarifyFeedback =
  | { kind: "none" }
  | { kind: "field"; message: string; draft: string }
  | { kind: "retry"; message: string; draft: string }
  | { kind: "gone" }
  | { kind: "session-ended" };

const none: ClarifyFeedback = { kind: "none" };

function draftOf(result: object): string {
  const values: unknown = Reflect.get(result, "values");
  if (typeof values !== "object" || values === null) return "";
  const title: unknown = Reflect.get(values, "title");
  return typeof title === "string" ? title : "";
}

function fieldMessage(result: object): string | null {
  const errors: unknown = Reflect.get(result, "fieldErrors");
  if (typeof errors !== "object" || errors === null) return null;
  const message: unknown = Reflect.get(errors, "title");
  return message === emptyMessage || message === tooLongMessage
    ? message
    : null;
}

/** Reads an action's data, or a fetcher's, without trusting its shape. */
export function readClarifyResult(result: unknown): ClarifyFeedback {
  if (typeof result !== "object" || result === null) return none;
  const message = fieldMessage(result);
  if (message !== null) {
    return { kind: "field", message, draft: draftOf(result) };
  }
  const error: unknown = Reflect.get(result, "error");
  if (error === "not-found") return { kind: "gone" };
  if (error === "session-ended") return { kind: "session-ended" };
  if (error === "unavailable") {
    return {
      kind: "retry",
      message: unavailableMessage,
      draft: draftOf(result),
    };
  }
  if (error === "rate-limited") {
    return {
      kind: "retry",
      message: rateLimitedMessage,
      draft: draftOf(result),
    };
  }
  return none;
}
