import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";

const seriousImpacts = new Set(["serious", "critical"]);

/** Fails when axe finds a serious or critical WCAG 2.2 AA violation on the page. */
export async function expectNoSeriousViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = violations.filter(
    (violation) =>
      violation.impact != null && seriousImpacts.has(violation.impact),
  );
  if (serious.length > 0) {
    const lines = serious.map(
      (violation) =>
        `${violation.id}: ${violation.help} (${String(violation.nodes.length)} nodes)`,
    );
    throw new Error(`Serious accessibility violations:\n${lines.join("\n")}`);
  }
}
