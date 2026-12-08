import { rm } from "node:fs/promises";
import { endToEndStateDirectory } from "./end-to-end-state.ts";

export default async function globalTeardown(): Promise<void> {
  await rm(endToEndStateDirectory(), { recursive: true, force: true });
}
