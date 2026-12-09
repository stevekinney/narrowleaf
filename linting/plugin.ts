// The project's own ESLint rules. See documentation/decisions/0011-kebab-case-names-and-full-words.md
// and documentation/decisions/0012-lint-limits-for-readable-code.md.
import type { ESLint } from "eslint";
import { fileName } from "./rules/file-name.ts";
import { maxLinesOfCode } from "./rules/max-lines-of-code.ts";
import { noBarrelFiles } from "./rules/no-barrel-files.ts";

export const narrowleafPlugin: ESLint.Plugin = {
  meta: { name: "narrowleaf" },
  rules: {
    "file-name": fileName,
    "max-lines-of-code": maxLinesOfCode,
    "no-barrel-files": noBarrelFiles,
  },
};
