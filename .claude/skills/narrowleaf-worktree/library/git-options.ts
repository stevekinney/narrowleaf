// Git options that write a file or run a program, for the allowlists that let git run as read-only
// (the acceptance checker's guard and the auto-allowed commands).

const writingOptions = ["output", "ext-diff", "textconv"];

/**
 * True for `--output`, `--ext-diff` or `--textconv`, with or without a value. Git accepts a long
 * option by any unambiguous prefix, so `--outp=x` is `--output=x`: a prefix of these counts too.
 * `--text` is its own option and does not.
 */
export function isWritingOption(word: string): boolean {
  if (!word.startsWith("--")) return false;
  const name = (word.slice(2).split("=")[0] ?? "").toLowerCase();
  return writingOptions.some(
    (option) =>
      name.startsWith(option) ||
      (name.length >= 2 && name !== "text" && option.startsWith(name)),
  );
}
