/** What goes back in the field after a failed save: the failed text, plus anything typed meanwhile. */
export function mergeFailedText(failed: string, typed: string): string {
  return typed === "" ? failed : `${failed} ${typed}`;
}
