// After a turn that edited files, proposes the test that covers them as the dim suggestion.
import type {
  EngineInterface,
  PluginOptions,
  PromptSuggestInput,
  PromptSuggestResult,
  Register,
} from "claude-code";

type Engine = EngineInterface;
type On = Parameters<Register>[0];

const editTools = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

/** The files the newest turn edited, oldest first: edits after the last prompt the person typed. */
async function editedFiles($: Engine): Promise<string[]> {
  const rows = await $.session.messages({ last: 200 });
  if (!Array.isArray(rows)) return [];
  const start = rows
    .map((row) => row.role === "user" && row.text !== "")
    .lastIndexOf(true);
  const files: string[] = [];
  for (const row of rows.slice(start + 1)) {
    for (const use of row.toolUses) {
      if (!editTools.has(use.tool) || use.isError) continue;
      const path = use.input.file_path ?? use.input.notebook_path;
      if (typeof path === "string") files.push(path);
    }
  }
  return files;
}

/** Spec names to try for a route file: `sign-in`, and for `a.b` also `a-b` and `a`. */
export function specCandidates(routeFile: string): string[] {
  const name = routeFile.replace(/\.[jt]sx?$/, "");
  const candidates = [
    name,
    name.replaceAll(".", "-"),
    name.split(".")[0] ?? name,
  ];
  return [...new Set(candidates)].filter((candidate) => candidate !== "");
}

async function suggestionFor($: Engine, path: string): Promise<string | null> {
  const route = /^(.*)\/applications\/web\/application\/routes\/([^/]+)$/.exec(
    path,
  );
  if (route?.[1] !== undefined && route[2] !== undefined) {
    for (const candidate of specCandidates(route[2])) {
      if (await $.fs.exists(`${route[1]}/tests/${candidate}.spec.ts`)) {
        return `Run the ${candidate} Playwright spec`;
      }
    }
    return null;
  }
  const spec = /\/tests\/([^/]+)\.spec\.ts$/.exec(path);
  if (spec?.[1] !== undefined) return `Run the ${spec[1]} Playwright spec`;
  const library = /\/packages\/([^/]+)\//.exec(path);
  if (library?.[1] !== undefined) return `Run the ${library[1]} Vitest suite`;
  if (path.includes("/.claude/skills/narrowleaf-worktree/")) {
    return "Run the plugin tests";
  }
  return null;
}

/** The suggestion for the newest edit that has one, or null. */
export async function nextPromptFor($: Engine): Promise<string | null> {
  const files = await editedFiles($);
  for (const path of files.reverse()) {
    const suggestion = await suggestionFor($, path);
    if (suggestion !== null) return suggestion;
  }
  return null;
}

type NextSuggest = (event: PromptSuggestInput) => Promise<PromptSuggestResult>;

/** The body of the `prompt.suggest` hook, exported so register.tsx can combine it with others. */
export async function suggestNextPrompt(
  $: Engine,
  event: PromptSuggestInput,
  next: NextSuggest,
): Promise<PromptSuggestResult> {
  if (event.origin.kind !== "suggestion") return await next(event);
  const text = await nextPromptFor($);
  return await next(text === null ? event : { ...event, text });
}

export function registerNextPrompt(on: On, _options: PluginOptions): void {
  // Matched, so the unmatched `prompt.suggest` slot stays free for another hook.
  on("prompt.suggest", { origin: { kind: "suggestion" } }, ($, event, next) =>
    suggestNextPrompt($, event, next),
  );
}
