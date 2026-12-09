import { expect, it } from "vitest";
import { captureCounter } from "./capture-counter.ts";

it("shows no counter up to 450", () => {
  expect(captureCounter(0)).toEqual({ showCounter: false, overLimit: false });
  expect(captureCounter(450)).toEqual({
    showCounter: false,
    overLimit: false,
  });
});

it("shows a muted counter from 451 to 500", () => {
  expect(captureCounter(451)).toEqual({ showCounter: true, overLimit: false });
  expect(captureCounter(500)).toEqual({ showCounter: true, overLimit: false });
});

it("is over the limit at 501", () => {
  expect(captureCounter(501)).toEqual({ showCounter: true, overLimit: true });
});
