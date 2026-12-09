import { randomBytes } from "node:crypto";
import type { TestInfo } from "@playwright/test";

/** A development name no other test, project or run shares. */
export function uniqueDevName(testInfo: TestInfo): string {
  return `dev-${testInfo.project.name}-${randomBytes(4).toString("hex")}`;
}
