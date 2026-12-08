// Reports a module that only re-exports other modules. Imports should point at
// the file that defines the thing (documentation/decisions/0012-lint-limits-for-readable-code.md).
import type { Rule } from "eslint";
import type { Program } from "estree";

type Statement = Program["body"][number];

function isReExport(statement: Statement): boolean {
  if (statement.type === "ExportAllDeclaration") return true;
  if (statement.type === "ImportDeclaration") return true;
  return (
    statement.type === "ExportNamedDeclaration" &&
    statement.declaration === null
  );
}

function isExport(statement: Statement): boolean {
  return (
    statement.type === "ExportAllDeclaration" ||
    statement.type === "ExportNamedDeclaration"
  );
}

export const noBarrelFiles: Rule.RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A module must define something, not only re-export other modules.",
    },
    schema: [],
    messages: {
      barrel:
        "This module only re-exports other modules. Import from the files that define these instead (decision record 0012).",
    },
  },
  create(context) {
    return {
      Program(node) {
        const onlyReExports =
          node.body.length > 0 && node.body.every(isReExport);
        if (onlyReExports && node.body.some(isExport)) {
          context.report({ node, messageId: "barrel" });
        }
      },
    };
  },
};
