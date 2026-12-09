// The project's own ESLint rules. See “0011 Kebab case names and full words”
// and “0012 Lint limits for readable code”.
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
