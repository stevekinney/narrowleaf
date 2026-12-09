// The naming rules from documentation/decisions/0011-kebab-case-names-and-full-words.md.
// The file-name check, the ESLint file-name rule and the ESLint identifier rule all read these lists.

/**
 * Abbreviations we don't write, each mapped to the words we write instead.
 * A map of string keys, so the identifier rule doesn't flag the abbreviations themselves.
 */
export const bannedAbbreviations: ReadonlyMap<string, readonly string[]> =
  new Map([
    ["app", ["application"]],
    ["apps", ["applications"]],
    ["doc", ["document"]],
    ["docs", ["documentation"]],
    ["config", ["configuration"]],
    ["conf", ["configuration"]],
    ["cfg", ["configuration"]],
    ["tmp", ["temporary"]],
    ["temp", ["temporary"]],
    ["src", ["source"]],
    ["lib", ["library"]],
    ["util", ["utility"]],
    ["utils", ["utilities"]],
    ["dir", ["directory"]],
    ["env", ["environment"]],
    ["ctx", ["context"]],
    ["req", ["request"]],
    ["res", ["response"]],
    ["err", ["error"]],
    ["e", ["error", "event"]],
    ["props", ["properties"]],
    ["params", ["parameters"]],
    ["args", ["arguments"]],
    ["fn", ["function"]],
    ["cb", ["callback"]],
    ["btn", ["button"]],
    ["nav", ["navigation"]],
    ["msg", ["message"]],
    ["idx", ["index"]],
    ["val", ["value"]],
    ["obj", ["object"]],
    ["str", ["string"]],
    ["num", ["number"]],
    ["el", ["element"]],
    ["pkg", ["package"]],
    ["db", ["database"]],
    ["prev", ["previous"]],
  ]);

/** Words that mark a file as a copy or a version of another one. */
export const versionMarkers: ReadonlySet<string> = new Set([
  "old",
  "new",
  "legacy",
  "deprecated",
  "copy",
  "backup",
  "bak",
  "orig",
  "final",
  "temp",
  "tmp",
  "updated",
  "fixed",
  "alt",
  "next",
  "wip",
  "draft",
]);

/** Paths from the repository root that a tool or a convention requires, along with everything under them. */
export const exemptPaths: ReadonlySet<string> = new Set([
  "README.md",
  "LICENSE",
  "AGENTS.md",
  "CLAUDE.md",
  "tmp",
  // Worktrunk reads its project hooks from `.config/wt.toml`.
  ".config",
]);

/** File names a tool requires, wherever they appear. */
export const exemptFileNames: ReadonlySet<string> = new Set([
  "README.md",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "components.json",
  "vite.config.ts",
  "vitest.config.ts",
  "playwright.config.ts",
  "react-router.config.ts",
  "eslint.config.ts",
  "wrangler.jsonc",
  "SKILL.md",
]);

const kebabCase = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const versionNumber = /^v?\d+$/;

/** The part of a name that the rules apply to: no leading dot, no extensions. */
function stem(segment: string): string {
  const withoutDot = segment.startsWith(".") ? segment.slice(1) : segment;
  return withoutDot.split(".")[0] ?? "";
}

function describeReplacement(word: string): string {
  return (bannedAbbreviations.get(word) ?? []).join('" or "');
}

function problemsWithSegment(segment: string): string[] {
  const name = stem(segment);
  if (!kebabCase.test(name)) {
    return [`"${segment}" isn't kebab-case`];
  }
  const words = name.split("-");
  const problems = words
    .filter((word) => bannedAbbreviations.has(word))
    .map(
      (word) =>
        `"${segment}" abbreviates: write "${describeReplacement(word)}", not "${word}"`,
    );
  const last = words.at(-1) ?? "";
  const isVersioned =
    words.length > 1 && (versionNumber.test(last) || versionMarkers.has(last));
  if (isVersioned || versionMarkers.has(name)) {
    problems.push(
      `"${segment}" is a versioned name: replace the file instead of adding "-${last}"`,
    );
  }
  return problems;
}

function isExemptPath(path: string): boolean {
  return [...exemptPaths].some(
    (exempt) => path === exempt || path.startsWith(`${exempt}/`),
  );
}

/** Every way a path, relative to the repository root and separated by "/", breaks the naming rules. */
export function problemsWithPath(path: string): string[] {
  if (isExemptPath(path)) return [];
  const segments = path.split("/");
  return segments.flatMap((segment, position) => {
    const isFile = position === segments.length - 1;
    if (isFile && exemptFileNames.has(segment)) return [];
    return problemsWithSegment(segment);
  });
}
