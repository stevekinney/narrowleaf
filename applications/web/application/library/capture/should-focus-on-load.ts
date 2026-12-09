type FocusOnLoadInputs = {
  /** A later page of the list: the person is paging, not capturing. */
  onLaterPage: boolean;
  /** The device has a mouse-style pointer. A touch screen would raise its keyboard. */
  precisePointer: boolean;
  activeElement: unknown;
  body: unknown;
};

/**
 * Whether the capture field takes focus when the page loads: on the first page, with a precise
 * pointer, and only when nothing else already has focus (a page that has focus on the body has
 * none).
 */
export function shouldFocusOnLoad({
  onLaterPage,
  precisePointer,
  activeElement,
  body,
}: FocusOnLoadInputs): boolean {
  if (onLaterPage || !precisePointer) return false;
  return activeElement === null || activeElement === body;
}
