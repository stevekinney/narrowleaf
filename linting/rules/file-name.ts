// Reports a linted file whose path breaks
// documentation/decisions/0011-kebab-case-names-and-full-words.md, so editors flag it as soon as it's opened.
// scripts/check-names.ts applies the same rules to every tracked path, including ones ESLint never sees.
import path from "node:path";
import type { Rule } from "eslint";
import { problemsWithPath } from "../naming-rules.ts";

export const fileName: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "File and directory names are kebab-case, full words and never versioned.",
    },
    schema: [],
    messages: { problem: "{{problem}} (decision record 0011)" },
  },
  create(context) {
    return {
      Program(node) {
        const relative = path.relative(context.cwd, context.filename);
        const portable = relative.split(path.sep).join("/");
        for (const problem of problemsWithPath(portable)) {
          context.report({ node, messageId: "problem", data: { problem } });
        }
      },
    };
  },
};
