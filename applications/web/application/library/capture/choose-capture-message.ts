import { failedMessage, tooLongMessage } from "./capture-messages.ts";

type MessageInputs = {
  overLimit: boolean;
  validationMessage: string | null;
  failed: boolean;
};

/**
 * One message at a time, by priority: over the limit, then a validation message, then a failed
 * save. `invalid` (the field's `aria-invalid`) is true only for the first two, because a failed
 * save isn't the person's fault.
 */
export function chooseCaptureMessage({
  overLimit,
  validationMessage,
  failed,
}: MessageInputs): { message: string; invalid: boolean } {
  if (overLimit) return { message: tooLongMessage, invalid: true };
  if (validationMessage !== null) {
    return { message: validationMessage, invalid: true };
  }
  return { message: failed ? failedMessage : "", invalid: false };
}
