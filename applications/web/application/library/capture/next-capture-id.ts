type NextCaptureIdInputs = {
  currentId: string;
  failedText: string | null;
  text: string;
  afterSuccess: boolean;
  generate: () => string;
};

/**
 * The id stays across a failure, so a retry finds a save that did commit. It changes after a
 * success, and when the text no longer matches the text that failed.
 */
export function nextCaptureId({
  currentId,
  failedText,
  text,
  afterSuccess,
  generate,
}: NextCaptureIdInputs): string {
  if (afterSuccess) return generate();
  if (failedText !== null && text !== failedText) return generate();
  return currentId;
}
