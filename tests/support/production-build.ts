import { loadEndpoints } from "../../scripts/worktree-dev/endpoints.ts";

const endpoints = loadEndpoints();

/** The production-build preview whose built `.dev.vars` sets `NARROWLEAF_DEV_USER`. */
export const guardedOrigin = endpoints.preview.origin;

/** The production-build preview whose built `.dev.vars` sets no variables. */
export const unguardedOrigin = endpoints.previewUnguarded.origin;
