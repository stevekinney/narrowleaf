import { describe, expect, it } from "vitest";
import { pendingCapture } from "./pending-capture.ts";

function submitted(id: string, title: string): FormData {
  const form = new FormData();
  form.set("id", id);
  form.set("title", title);
  return form;
}

describe("pendingCapture", () => {
  it("is null when the fetcher is idle", () => {
    expect(
      pendingCapture({
        state: "idle",
        formData: submitted("a", "Renew passport"),
        itemIds: [],
        onLaterPage: false,
      }),
    ).toBeNull();
  });

  it("is null on a later page", () => {
    expect(
      pendingCapture({
        state: "submitting",
        formData: submitted("a", "Renew passport"),
        itemIds: [],
        onLaterPage: true,
      }),
    ).toBeNull();
  });

  it("is null once the id is among the loaded items", () => {
    expect(
      pendingCapture({
        state: "loading",
        formData: submitted("a", "Renew passport"),
        itemIds: ["b", "a"],
        onLaterPage: false,
      }),
    ).toBeNull();
  });

  it("is null when the title is empty", () => {
    expect(
      pendingCapture({
        state: "submitting",
        formData: submitted("a", "   "),
        itemIds: [],
        onLaterPage: false,
      }),
    ).toBeNull();
  });

  it("is null when there is no form data", () => {
    expect(
      pendingCapture({
        state: "submitting",
        formData: undefined,
        itemIds: [],
        onLaterPage: false,
      }),
    ).toBeNull();
  });

  it("is the submitted id and the normalized title while in flight", () => {
    expect(
      pendingCapture({
        state: "submitting",
        formData: submitted("a", "  Renew\npassport "),
        itemIds: ["b"],
        onLaterPage: false,
      }),
    ).toEqual({ id: "a", title: "Renew passport" });
  });
});
