import { describe, expect, it } from "vitest";
import {
  capturedAnnouncement,
  emptyMessage,
  failedMessage,
  fieldErrorMessage,
  tooLongMessage,
} from "./capture-messages.ts";

describe("capture messages", () => {
  it("are exactly the sentences the contract names", () => {
    expect(emptyMessage).toBe("Enter something to capture.");
    expect(tooLongMessage).toBe(
      "Keep it under 500 characters. You can add detail when you clarify it.",
    );
    expect(failedMessage).toBe(
      "Couldn't save that. Your text is still here, so try again.",
    );
    expect(capturedAnnouncement("Renew passport")).toBe(
      "Captured “Renew passport”.",
    );
  });

  it("maps each field error code to its copy", () => {
    expect(fieldErrorMessage("empty")).toBe(emptyMessage);
    expect(fieldErrorMessage("too-long")).toBe(tooLongMessage);
    expect(fieldErrorMessage("invalid-id")).toBe(failedMessage);
  });
});
