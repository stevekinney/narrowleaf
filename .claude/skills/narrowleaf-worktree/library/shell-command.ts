// A small reader for the shell text of a Bash tool call: enough to tell which programs it runs and
// with which flags, without being fooled by words inside quotes or a heredoc. It is not a shell:
// it does not expand anything and it errs towards seeing a command, never towards hiding one.

export type Word = {
  text: string;
  /**
   * True when any part of the word was quoted or escaped. It matters only for `NAME=value`
   * prefixes: the shell strips quotes before the program sees them, so `"-f"` is still a flag.
   */
  isQuoted: boolean;
  /** The word's leading characters up to its first quote or escape: `FOO=` in `FOO="bar"`. */
  bare: string;
};

// Programs that run the rest of the line as a command, with their options that take a value, so
// `sudo -u root pkill …` is read as `pkill …`.
const wrappers = new Map<string, string>([
  ["sudo", "ugpCDhrtUT"],
  ["command", ""],
  ["env", "uCS"],
  ["time", "o"],
  ["nohup", ""],
  ["exec", "a"],
  ["nice", "n"],
  ["builtin", ""],
]);
const shells = new Set(["bash", "sh", "zsh", "dash"]);
// Reserved words that can stand where a program goes: the program is the word after them, so
// `if true; then pkill -f vite; fi` is read as running `pkill`.
const reservedWords = new Set([
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "do",
  "done",
  "while",
  "until",
  "!",
  "{",
  "}",
  "coproc",
]);
const maximumDepth = 3;

type Scanner = {
  commands: Word[][];
  words: Word[];
  text: string;
  isQuoted: boolean;
  bare: string;
  hasWord: boolean;
  heredocs: { delimiter: string; isIndented: boolean; expands: boolean }[];
};

// Bash runs `$(…)` and backticks inside double quotes and unquoted heredocs, so their commands are
// read too. Single-quoted text stays literal.

/** The index of the backtick that closes one opened before `start`, or the end of the text. */
function backtickEnd(source: string, start: number): number {
  let index = start;
  while (index < source.length && source[index] !== "`") {
    index += source[index] === "\\" ? 2 : 1;
  }
  return Math.min(index, source.length);
}

/** The index of the `"` that closes one opened before `start`, or the end of the text. */
function doubleQuoteEnd(source: string, start: number): number {
  let index = start;
  while (index < source.length && source[index] !== '"') {
    if (source[index] === "\\") index += 2;
    else if (source.startsWith("$(", index)) {
      index = substitutionEnd(source, index + 2) + 1;
    } else if (source[index] === "`")
      index = backtickEnd(source, index + 1) + 1;
    else index += 1;
  }
  return Math.min(index, source.length);
}

/** The index of the `)` that closes a `$(` opened before `start`, or the end of the text. */
function substitutionEnd(source: string, start: number): number {
  let depth = 1;
  let index = start;
  while (index < source.length) {
    const character = source[index];
    if (character === "\\") index += 2;
    else if (character === "'") {
      const close = source.indexOf("'", index + 1);
      index = close === -1 ? source.length : close + 1;
    } else if (character === '"') index = doubleQuoteEnd(source, index + 1) + 1;
    else {
      if (character === "(") depth += 1;
      if (character === ")") depth -= 1;
      if (depth === 0) return index;
      index += 1;
    }
  }
  return source.length;
}

/** A substitution starting at `index`: its body and the index after it, or null when there is none. */
function substitutionAt(
  source: string,
  index: number,
): { body: string; next: number } | null {
  if (source.startsWith("$(", index)) {
    const end = substitutionEnd(source, index + 2);
    return { body: source.slice(index + 2, end), next: end + 1 };
  }
  if (source[index] === "`") {
    const end = backtickEnd(source, index + 1);
    return { body: source.slice(index + 1, end), next: end + 1 };
  }
  return null;
}

/** The bodies of the substitutions in text that expands them, such as an unquoted heredoc. */
function substitutionsIn(source: string): string[] {
  const bodies: string[] = [];
  let index = 0;
  while (index < source.length) {
    const found = substitutionAt(source, index);
    if (found !== null) bodies.push(found.body);
    if (found !== null) index = found.next;
    else index += source[index] === "\\" ? 2 : 1;
  }
  return bodies;
}

function endWord(scanner: Scanner): void {
  if (scanner.hasWord) {
    scanner.words.push({
      text: scanner.text,
      isQuoted: scanner.isQuoted,
      bare: scanner.bare,
    });
  }
  scanner.text = "";
  scanner.isQuoted = false;
  scanner.bare = "";
  scanner.hasWord = false;
}

function endCommand(scanner: Scanner): void {
  endWord(scanner);
  if (scanner.words.length > 0) scanner.commands.push(scanner.words);
  scanner.words = [];
}

function addCharacter(scanner: Scanner, character: string): void {
  if (!scanner.isQuoted) scanner.bare += character;
  scanner.text += character;
  scanner.hasWord = true;
}

/** Reads a quoted run starting after its opening mark; returns the index after the closing one. */
function readQuoted(
  scanner: Scanner,
  source: string,
  start: number,
  mark: string,
): number {
  scanner.isQuoted = true;
  scanner.hasWord = true;
  let index = start;
  while (index < source.length && source[index] !== mark) {
    const found = mark === '"' ? substitutionAt(source, index) : null;
    if (found !== null) {
      scanner.commands.push(...scan(found.body));
      scanner.text += source.slice(index, found.next);
      index = found.next;
      continue;
    }
    if (mark === '"' && source[index] === "\\" && index + 1 < source.length) {
      index += 1;
    }
    scanner.text += source[index] ?? "";
    index += 1;
  }
  return index + 1;
}

/** Reads the delimiter word after `<<`; returns where the scan resumes. */
function readHeredocStart(
  scanner: Scanner,
  source: string,
  start: number,
): number {
  let index = start;
  const isIndented = source[index] === "-";
  if (isIndented) index += 1;
  while (source[index] === " " || source[index] === "\t") index += 1;
  let delimiter = "";
  let expands = true;
  while (index < source.length && !/[\s;&|()<>]/.test(source[index] ?? "")) {
    const character = source[index] ?? "";
    if (character !== "'" && character !== '"' && character !== "\\") {
      delimiter += character;
    } else expands = false;
    index += 1;
  }
  if (delimiter !== "") {
    scanner.heredocs.push({ delimiter, isIndented, expands });
  }
  return index;
}

/** Skips the bodies of the heredocs opened on the line that just ended. */
function skipHeredocBodies(scanner: Scanner, source: string, start: number) {
  let index = start;
  for (const heredoc of scanner.heredocs) {
    while (index < source.length) {
      const end = source.indexOf("\n", index);
      const line = source.slice(index, end === -1 ? source.length : end);
      index = end === -1 ? source.length : end + 1;
      const candidate = heredoc.isIndented ? line.trim() : line;
      if (candidate === heredoc.delimiter) break;
      if (heredoc.expands) {
        scanner.commands.push(...substitutionsIn(line).flatMap(scan));
      }
    }
  }
  scanner.heredocs = [];
  return index;
}

function scan(source: string): Word[][] {
  const scanner: Scanner = {
    commands: [],
    words: [],
    text: "",
    isQuoted: false,
    bare: "",
    hasWord: false,
    heredocs: [],
  };
  let index = 0;
  while (index < source.length) {
    const character = source[index] ?? "";
    if (character === "'" || character === '"') {
      index = readQuoted(scanner, source, index + 1, character);
    } else if (character === "\\") {
      scanner.isQuoted = true;
      addCharacter(scanner, source[index + 1] ?? "");
      index += 2;
    } else if (character === "\n") {
      endCommand(scanner);
      index = skipHeredocBodies(scanner, source, index + 1);
    } else if (source.startsWith("<<", index) && source[index + 2] !== "<") {
      endWord(scanner);
      index = readHeredocStart(scanner, source, index + 2);
    } else if (character === "#" && !scanner.hasWord) {
      while (index < source.length && source[index] !== "\n") index += 1;
    } else if (/[;&|()`]/.test(character)) {
      endCommand(scanner);
      index += 1;
    } else if (character === " " || character === "\t") {
      endWord(scanner);
      index += 1;
    } else {
      addCharacter(scanner, character);
      index += 1;
    }
  }
  endCommand(scanner);
  return scanner.commands;
}

/** `NAME=value`, where the name and `=` are unquoted; the value may be quoted, as in `FOO="bar"`. */
const isAssignment = (word: Word): boolean =>
  /^[A-Za-z_][A-Za-z0-9_]*=/.test(word.bare);

/** The index after a wrapper's own options, such as `-u root` in `sudo -u root …`. */
function afterWrapperOptions(
  words: readonly Word[],
  start: number,
  valueLetters: string,
): number {
  let index = start;
  while (index < words.length) {
    const text = words[index]?.text ?? "";
    if (text === "--") return index + 1;
    if (!text.startsWith("-") || text === "-") return index;
    // A short cluster ending in a letter that takes a value (`-u`, not `-uroot`) consumes the next word.
    const last = text.at(-1) ?? "";
    const takesNext = /^-[a-zA-Z]+$/.test(text) && valueLetters.includes(last);
    index += takesNext ? 2 : 1;
  }
  return index;
}

/** Drops leading `NAME=value` words and wrappers such as `sudo` or `env`, leaving the program first. */
function withoutPrefixes(words: Word[]): Word[] {
  let index = 0;
  while (index < words.length) {
    const word = words[index];
    if (word === undefined) break;
    const valueLetters = wrappers.get(programOf([word]));
    if (isAssignment(word) || reservedWords.has(word.text)) index += 1;
    // `function name { … }`: the name is not a program.
    else if (word.text === "function") index += 2;
    else if (valueLetters !== undefined) {
      index = afterWrapperOptions(words, index + 1, valueLetters);
    } else break;
  }
  return words.slice(index);
}

export const programOf = (words: readonly Word[]): string =>
  (words[0]?.text ?? "").split("/").pop() ?? "";

/** The text a `bash -c "..."` or `eval ...` hands to a nested shell, or null. */
function nestedSource(words: Word[]): string | null {
  const program = programOf(words);
  if (program === "eval") {
    return words
      .slice(1)
      .map((word) => word.text)
      .join(" ");
  }
  if (!shells.has(program)) return null;
  const flag = words.findIndex(
    (word, position) =>
      position > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(word.text),
  );
  return flag === -1 ? null : (words[flag + 1]?.text ?? null);
}

/** Every simple command in the text, program first, looking inside `bash -c` and `eval`. */
export function shellCommands(source: string, depth = 0): Word[][] {
  const found: Word[][] = [];
  for (const command of scan(source)) {
    const words = withoutPrefixes(command);
    if (words.length === 0) continue;
    found.push(words);
    const nested = nestedSource(words);
    if (nested !== null && depth < maximumDepth) {
      found.push(...shellCommands(nested, depth + 1));
    }
  }
  return found;
}

/** The words before a `--` that ends the options, after the program; quoting changes nothing. */
function optionsAndOperands(words: readonly Word[]): {
  options: Word[];
  operands: Word[];
} {
  const rest = words.slice(1);
  const end = rest.findIndex((word) => word.text === "--");
  const before = end === -1 ? rest : rest.slice(0, end);
  const after = end === -1 ? [] : rest.slice(end + 1);
  return {
    options: before.filter((word) => word.text.startsWith("-")),
    operands: [
      ...before.filter((word) => !word.text.startsWith("-")),
      ...after,
    ],
  };
}

/** The words that read as flags, quoted or not, up to a `--`. */
export const flagsOf = (words: readonly Word[]): string[] =>
  optionsAndOperands(words).options.map((word) => word.text);

/** The words that are not flags, after the program. */
export const argumentsOf = (words: readonly Word[]): Word[] =>
  optionsAndOperands(words).operands;
