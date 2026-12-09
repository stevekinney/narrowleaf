import { normalizeTitle } from "@narrowleaf/domain/normalize-title";

type PendingCaptureInputs = {
  state: "idle" | "loading" | "submitting";
  formData: FormData | undefined;
  itemIds: readonly string[];
  onLaterPage: boolean;
};

export type PendingCaptureValue = { id: string; title: string };

/**
 * The capture in flight, as a row to show: its submitted id and normalized title, until the real
 * row arrives in `itemIds`. Never on a later page, and never when the title wouldn't be accepted.
 */
export function pendingCapture({
  state,
  formData,
  itemIds,
  onLaterPage,
}: PendingCaptureInputs): PendingCaptureValue | null {
  if (state === "idle" || formData === undefined || onLaterPage) return null;
  const id = formData.get("id");
  if (typeof id !== "string" || itemIds.includes(id)) return null;
  const title = normalizeTitle(formData.get("title"));
  return title.ok ? { id, title: title.title } : null;
}
