export function displayNameErrorMessage(error: "empty" | "too-long"): string {
  return error === "empty"
    ? "Enter a display name."
    : "Keep it under 80 characters.";
}
