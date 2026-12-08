import { derivePorts } from "../../scripts/ports.ts";

const ports = derivePorts();

/** The production-build preview whose built `.dev.vars` sets `NARROWLEAF_DEV_USER`. */
export const guardedOrigin = `http://localhost:${String(ports.preview)}`;

/** The production-build preview whose built `.dev.vars` sets no variables. */
export const unguardedOrigin = `http://localhost:${String(ports.previewUnguarded)}`;
