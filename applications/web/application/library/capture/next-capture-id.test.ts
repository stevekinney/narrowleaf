import { describe, expect, it } from "vitest";
import { nextCaptureId } from "./next-capture-id.ts";

const generate = () => "new-id";

describe("nextCaptureId", () => {
  it("stays across a failure with the same text", () => {
    expect(
      nextCaptureId({
        currentId: "old-id",
        failedText: "Renew passport",
        text: "Renew passport",
        afterSuccess: false,
        generate,
      }),
    ).toBe("old-id");
  });

  it("changes after a success", () => {
    expect(
      nextCaptureId({
        currentId: "old-id",
        failedText: null,
        text: "",
        afterSuccess: true,
        generate,
      }),
    ).toBe("new-id");
  });

  it("changes when the text differs from the text that failed", () => {
    expect(
      nextCaptureId({
        currentId: "old-id",
        failedText: "Renew passport",
        text: "Renew passport today",
        afterSuccess: false,
        generate,
      }),
    ).toBe("new-id");
  });

  it("stays when nothing failed and it isn't after a success", () => {
    expect(
      nextCaptureId({
        currentId: "old-id",
        failedText: null,
        text: "anything",
        afterSuccess: false,
        generate,
      }),
    ).toBe("old-id");
  });
});
