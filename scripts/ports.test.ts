import { describe, expect, it } from "vitest";
import { portsForPath } from "./ports.ts";

describe("portsForPath", () => {
  it("derives the documented ports for a known path", () => {
    expect(portsForPath("/Users/example/narrowleaf")).toEqual({
      dev: 5683,
      inspector: 9683,
      endToEnd: 6683,
      preview: 7683,
      previewUnguarded: 8683,
    });
  });

  it("keeps every port in range and at a fixed offset from the dev port", () => {
    for (let index = 0; index < 50; index += 1) {
      const ports = portsForPath(`/worktrees/narrowleaf-${String(index)}`);
      expect(ports.dev).toBeGreaterThanOrEqual(5200);
      expect(ports.dev).toBeLessThanOrEqual(5899);
      expect(ports.inspector).toBe(ports.dev + 4000);
      expect(ports.endToEnd).toBe(ports.dev + 1000);
      expect(ports.preview).toBe(ports.dev + 2000);
      expect(ports.previewUnguarded).toBe(ports.dev + 3000);
    }
  });
});
