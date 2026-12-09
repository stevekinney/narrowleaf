// Fails a file with more than `max` lines of code, not counting blank lines and comments.
// The core max-lines rule warns at 400; this rule is the 600-line error from
// documentation/decisions/0012-lint-limits-for-readable-code.md. ESLint gives one rule one severity,
// so the two limits need two rules.
import type { Rule } from "eslint";

/** Counts the lines that hold at least one token; blank lines and comment-only lines hold none. */
function countLinesOfCode(sourceCode: Rule.RuleContext["sourceCode"]): number {
  const lines = new Set<number>();
  for (const token of sourceCode.ast.tokens) {
    for (
      let line = token.loc.start.line;
      line <= token.loc.end.line;
      line += 1
    ) {
      lines.add(line);
    }
  }
  return lines.size;
}

export const maxLinesOfCode: Rule.RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Limit a file's lines of code, not counting blank lines and comments.",
    },
    schema: [
      {
        type: "object",
        properties: { max: { type: "integer", minimum: 1 } },
        required: ["max"],
        additionalProperties: false,
      },
    ],
    messages: {
      tooLong:
        "This file has {{count}} lines of code; the limit is {{max}}. Split it (decision record 0012).",
    },
  },
  create(context) {
    const { max } = context.options[0] as { max: number };
    return {
      Program(node) {
        const count = countLinesOfCode(context.sourceCode);
        if (count > max) {
          context.report({
            node,
            messageId: "tooLong",
            data: { count: String(count), max: String(max) },
          });
        }
      },
    };
  },
};
