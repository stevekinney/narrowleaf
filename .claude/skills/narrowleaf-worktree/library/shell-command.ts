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

// Programs that run the rest of the line as a command, so `sudo -u root pkill …` is read as
// `pkill …`. For each: the short options that take the next word as a value, the long options that
// do, and how many operands come before the command (`timeout 5 pkill …`).
type Wrapper = { values: string; longValues?: string[]; operands?: number };
const wrappers = new Map<string, Wrapper>([
  ["sudo", { values: "ugpCDhrtUT", longValues: ["--user", "--group"] }],
  ["doas", { values: "uC" }],
  ["command", { values: "" }],
  ["env", { values: "uCS", longValues: ["--unset", "--chdir"] }],
  ["time", { values: "o" }],
  ["nohup", { values: "" }],
  ["exec", { values: "a" }],
  ["nice", { values: "n", longValues: ["--adjustment"] }],
  ["builtin", { values: "" }],
  ["setsid", { values: "" }],
  ["stdbuf", { values: "ioe" }],
  ["caffeinate", { values: "tw" }],
  ["watch", { values: "nd", longValues: ["--interval"] }],
  [
    "timeout",
    {
      values: "sk",
      longValues: ["--signal", "--kill-after"],
      operands: 1,
    },
  ],
  [
    "xargs",
    {
      values: "InLPdEsa",
      longValues: [
        "--max-args",
        "--max-lines",
        "--max-procs",
        "--delimiter",
        "--arg-file",
        "--max-chars",
      ],
    },
  ],
]);
// `find … -exec pkill … ;` runs the words between one of these and `;` or `+`.
const findActions = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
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
  /** True after a redirection operator: the next word is its target, not part of the command. */
  isRedirectTarget: boolean;
  /** True after `<<<`: the target is text the command reads on its standard input. */
  isHereString: boolean;
  /** The here-strings of the command being read. */
  hereStrings: string[];
  /** The command piped into the one being read, as in `echo … | sh`. */
  pipeSource: Word[] | null;
  /** Where the current line's commands start in `commands`. */
  lineStart: number;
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

function clearWord(scanner: Scanner): void {
  scanner.text = "";
  scanner.isQuoted = false;
  scanner.bare = "";
  scanner.hasWord = false;
}

function endWord(scanner: Scanner): void {
  if (scanner.hasWord && scanner.isRedirectTarget) {
    if (scanner.isHereString) scanner.hereStrings.push(scanner.text);
    scanner.isRedirectTarget = false;
    scanner.isHereString = false;
  } else if (scanner.hasWord) {
    scanner.words.push({
      text: scanner.text,
      isQuoted: scanner.isQuoted,
      bare: scanner.bare,
    });
  }
  clearWord(scanner);
}

// A shell with no `-c` runs what it reads on standard input: a heredoc on its line, a here-string,
// or what `echo` or `printf` pipes into it. Quoting a heredoc's delimiter stops the outer shell
// expanding the body, not the inner one running it.

/** True for `bash`, `sh -s` and the like, which read their script from standard input. */
function readsScriptFromInput(words: Word[]): boolean {
  const command = withoutPrefixes(words);
  if (!shells.has(programOf(command)) || nestedSource(command) !== null) {
    return false;
  }
  // `bash script.sh` runs the file, not its input; `bash -s arg` and `bash -` still read input.
  const operand = command.slice(1).find((word) => !word.text.startsWith("-"));
  return operand === undefined || command.some((word) => word.text === "-s");
}

/** The text `echo` or `printf` writes, as near as a reader can tell without running it. */
function printedText(words: Word[]): string | null {
  const command = withoutPrefixes(words);
  if (!["echo", "printf"].includes(programOf(command))) return null;
  return command
    .slice(1)
    .filter((word) => !/^-[neE]+$/.test(word.text))
    .map((word) => word.text.replaceAll("\\n", "\n"))
    .join(" ");
}

function endCommand(scanner: Scanner): void {
  endWord(scanner);
  scanner.isRedirectTarget = false;
  scanner.isHereString = false;
  const words = scanner.words;
  if (words.length > 0) scanner.commands.push(words);
  if (words.length > 0 && readsScriptFromInput(words)) {
    const piped =
      scanner.pipeSource === null ? null : printedText(scanner.pipeSource);
    const scripts = [
      ...scanner.hereStrings,
      ...(piped === null ? [] : [piped]),
    ];
    scanner.commands.push(...scripts.flatMap(scan));
  }
  scanner.hereStrings = [];
  scanner.pipeSource = null;
  scanner.words = [];
}

/** Ends the command at `;`, `&`, `|`, `(`, `)` or a backtick, noting a pipe into the next one. */
function readSeparator(scanner: Scanner, source: string, index: number) {
  const ending = scanner.words;
  const isPipe =
    source[index] === "|" &&
    source[index + 1] !== "|" &&
    source[index - 1] !== "|";
  endCommand(scanner);
  if (isPipe) scanner.pipeSource = ending;
  return index + 1;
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
    if (mark === '"' && source.startsWith("\\\n", index)) {
      index += 2;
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

const ansiEscapes: Record<string, string> = {
  a: "\x07",
  b: "\b",
  e: "\x1b",
  E: "\x1b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
};

/** One escape inside `$'…'` starting after its backslash: the text and the index after it. */
function ansiEscape(source: string, start: number): [string, number] {
  const character = source[start] ?? "";
  const numeric =
    /^(?:x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|[0-7]{1,3})/.exec(
      source.slice(start, start + 9),
    )?.[0];
  if (numeric !== undefined) {
    const isOctal = /^[0-7]/.test(numeric);
    const code = Number.parseInt(
      isOctal ? numeric : numeric.slice(1),
      isOctal ? 8 : 16,
    );
    return [String.fromCodePoint(code), start + numeric.length];
  }
  if (character === "c")
    return [
      String.fromCharCode((source.codePointAt(start + 1) ?? 64) & 31),
      start + 2,
    ];
  return [ansiEscapes[character] ?? character, start + 1];
}

/** Reads a `$'…'` run starting after its opening quote, decoding escapes as Bash does. */
function readAnsiQuoted(
  scanner: Scanner,
  source: string,
  start: number,
): number {
  scanner.isQuoted = true;
  scanner.hasWord = true;
  let index = start;
  while (index < source.length && source[index] !== "'") {
    if (source[index] === "\\") {
      const [text, next] = ansiEscape(source, index + 1);
      scanner.text += text;
      index = next;
    } else {
      scanner.text += source[index] ?? "";
      index += 1;
    }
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

/**
 * Reads a redirection starting at `<` or `>`: a heredoc, or an operator such as `>`, `2>>`, `>&`,
 * `<>` or `<<<`. The file descriptor before it (`2` in `2>/dev/null`) and the target after it are
 * not command words, so `2>/dev/null pkill -f vite` is read as `pkill -f vite`. A `<(…)` or `>(…)`
 * has no target word: its `(` starts a command, which is read as usual.
 */
function readRedirection(
  scanner: Scanner,
  source: string,
  start: number,
): number {
  if (source.startsWith("<<", start) && source[start + 2] !== "<") {
    endWord(scanner);
    return readHeredocStart(scanner, source, start + 2);
  }
  const isDescriptor =
    !scanner.isQuoted && /^(?:\d+|\{[A-Za-z_]\w*\})$/.test(scanner.text);
  if (isDescriptor) clearWord(scanner);
  else endWord(scanner);
  let index = start + 1;
  while (index < start + 3 && /[<>&|]/.test(source[index] ?? "")) index += 1;
  scanner.isRedirectTarget = true;
  scanner.isHereString = source.startsWith("<<<", start);
  return index;
}

/**
 * Skips the bodies of the heredocs opened on the line that just ended, reading the commands they
 * run: substitutions in an unquoted body, and the whole body when a shell on that line reads it.
 */
function skipHeredocBodies(scanner: Scanner, source: string, start: number) {
  const feedsShell = scanner.commands
    .slice(scanner.lineStart)
    .some(readsScriptFromInput);
  let index = start;
  for (const heredoc of scanner.heredocs) {
    const body: string[] = [];
    while (index < source.length) {
      const end = source.indexOf("\n", index);
      const line = source.slice(index, end === -1 ? source.length : end);
      index = end === -1 ? source.length : end + 1;
      const candidate = heredoc.isIndented ? line.trim() : line;
      if (candidate === heredoc.delimiter) break;
      body.push(line);
      if (heredoc.expands) {
        scanner.commands.push(...substitutionsIn(line).flatMap(scan));
      }
    }
    if (feedsShell) scanner.commands.push(...scan(body.join("\n")));
  }
  scanner.heredocs = [];
  scanner.lineStart = scanner.commands.length;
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
    isRedirectTarget: false,
    isHereString: false,
    hereStrings: [],
    pipeSource: null,
    lineStart: 0,
  };
  let index = 0;
  while (index < source.length) {
    const character = source[index] ?? "";
    if (character === "'" || character === '"') {
      index = readQuoted(scanner, source, index + 1, character);
    } else if (source.startsWith("$'", index)) {
      index = readAnsiQuoted(scanner, source, index + 2);
    } else if (source.startsWith('$"', index)) {
      // A locale string reads as a double-quoted one.
      index = readQuoted(scanner, source, index + 2, '"');
    } else if (source.startsWith("\\\n", index)) {
      // A line continuation: Bash removes both characters, so they make no word.
      index += 2;
    } else if (character === "\\") {
      scanner.isQuoted = true;
      addCharacter(scanner, source[index + 1] ?? "");
      index += 2;
    } else if (character === "\n") {
      endCommand(scanner);
      index = skipHeredocBodies(scanner, source, index + 1);
    } else if (character === "<" || character === ">") {
      index = readRedirection(scanner, source, index);
    } else if (character === "#" && !scanner.hasWord) {
      while (index < source.length && source[index] !== "\n") index += 1;
    } else if (/[;&|()`]/.test(character)) {
      index = readSeparator(scanner, source, index);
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
  wrapper: Wrapper,
): number {
  let index = start;
  while (index < words.length) {
    const text = words[index]?.text ?? "";
    if (text === "--") return index + 1;
    if (!text.startsWith("-") || text === "-") break;
    // A short cluster ending in a letter that takes a value (`-u`, not `-uroot`) consumes the next
    // word, and so does a long option that takes one, written without `=`.
    const last = text.at(-1) ?? "";
    const takesNext =
      (/^-[a-zA-Z]+$/.test(text) && wrapper.values.includes(last)) ||
      (wrapper.longValues ?? []).includes(text);
    index += takesNext ? 2 : 1;
  }
  return index + (wrapper.operands ?? 0);
}

/** Drops leading `NAME=value` words and wrappers such as `sudo` or `env`, leaving the program first. */
function withoutPrefixes(words: Word[]): Word[] {
  let index = 0;
  while (index < words.length) {
    const word = words[index];
    if (word === undefined) break;
    const wrapper = wrappers.get(programOf([word]));
    if (isAssignment(word) || reservedWords.has(word.text)) index += 1;
    // `function name { … }`: the name is not a program.
    else if (word.text === "function") index += 2;
    else if (wrapper !== undefined) {
      index = afterWrapperOptions(words, index + 1, wrapper);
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

/** The commands `find … -exec … ;` runs, as words. */
function findExecCommands(words: readonly Word[]): Word[][] {
  if (programOf(words) !== "find") return [];
  const commands: Word[][] = [];
  let current: Word[] | null = null;
  for (const word of words.slice(1)) {
    if (current === null) {
      if (findActions.has(word.text)) current = [];
    } else if (word.text === ";" || word.text === "+") {
      commands.push(current);
      current = null;
    } else current.push(word);
  }
  if (current !== null) commands.push(current);
  return commands;
}

/**
 * The text a `git -c alias.name=…` defines, as shell: `!cmd` runs `cmd`, anything else runs
 * `git …`. The alias may be what the command goes on to call, so each one is read.
 */
function gitAliasSources(words: readonly Word[]): string[] {
  if (programOf(words) !== "git") return [];
  const sources: string[] = [];
  words.forEach((word, position) => {
    const setting = word.text === "-c" ? (words[position + 1]?.text ?? "") : "";
    const value = /^alias\.[^=]+=(.*)$/s.exec(setting)?.[1];
    if (value === undefined) return;
    sources.push(value.startsWith("!") ? value.slice(1) : `git ${value}`);
  });
  return sources;
}

/** Adds one simple command and every command it runs in turn to `found`. */
function addCommand(command: Word[], depth: number, found: Word[][]): void {
  const words = withoutPrefixes(command);
  if (words.length === 0) return;
  found.push(words);
  if (depth >= maximumDepth) return;
  for (const inner of findExecCommands(words))
    addCommand(inner, depth + 1, found);
  const nested = nestedSource(words);
  const sources = [
    ...(nested === null ? [] : [nested]),
    ...gitAliasSources(words),
  ];
  for (const source of sources) found.push(...shellCommands(source, depth + 1));
}

/** Every simple command in the text, program first, looking inside `bash -c`, `eval`, `find -exec`
 * and git aliases. */
export function shellCommands(source: string, depth = 0): Word[][] {
  const found: Word[][] = [];
  for (const command of scan(source)) addCommand(command, depth, found);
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
