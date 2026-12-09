/** `length` is in graphemes. The counter appears above 450; the error is above 500. */
export function captureCounter(length: number): {
  showCounter: boolean;
  overLimit: boolean;
} {
  return { showCounter: length > 450, overLimit: length > 500 };
}
