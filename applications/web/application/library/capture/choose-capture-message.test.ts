import { describe, expect, it } from "vitest";
import {
  emptyMessage,
  failedMessage,
  tooLongMessage,
} from "./capture-messages.ts";
import { chooseCaptureMessage } from "./choose-capture-message.ts";

describe("chooseCaptureMessage", () => {
  it("puts the over-limit copy ahead of a validation message and a failed save", () => {
    expect(
      chooseCaptureMessage({
        overLimit: true,
        validationMessage: emptyMessage,
        failed: true,
      }),
    ).toEqual({ message: tooLongMessage, invalid: true });
  });

  it("puts a validation message ahead of a failed save", () => {
    expect(
      chooseCaptureMessage({
        overLimit: false,
        validationMessage: emptyMessage,
        failed: true,
      }),
    ).toEqual({ message: emptyMessage, invalid: true });
  });

  it("shows only a failed save when nothing else applies, and that isn't invalid", () => {
    expect(
      chooseCaptureMessage({
        overLimit: false,
        validationMessage: null,
        failed: true,
      }),
    ).toEqual({ message: failedMessage, invalid: false });
  });

  it("shows nothing when nothing applies", () => {
    expect(
      chooseCaptureMessage({
        overLimit: false,
        validationMessage: null,
        failed: false,
      }),
    ).toEqual({ message: "", invalid: false });
  });
});
