import { taskListSlot } from "./live-inbox.ts";

export type ScrollAnchor = { elementId: string; top: number };

/**
 * The first row in view, when the person has scrolled down the page, so a row added above it
 * doesn't move what they're reading. At the top of the page there is nothing to hold.
 */
export function captureScrollAnchor(): ScrollAnchor | null {
  if (window.scrollY <= 0) return null;
  const rows = document.querySelectorAll(
    `[data-slot="${taskListSlot}"] input[type="checkbox"]`,
  );
  for (const row of rows) {
    const { top, bottom } = row.getBoundingClientRect();
    if (bottom > 0 && row.id !== "") return { elementId: row.id, top };
  }
  return null;
}

/** Scrolls by the distance the anchor row moved, if it is still in the list. */
export function restoreScrollAnchor(anchor: ScrollAnchor): void {
  const row = document.getElementById(anchor.elementId);
  if (row === null) return;
  const moved = row.getBoundingClientRect().top - anchor.top;
  if (moved !== 0) window.scrollBy(0, moved);
}
