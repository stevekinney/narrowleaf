import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import packageManifest from "../package.json" with { type: "json" };
import { Notice } from "./notice.tsx";

const tones = ["warning", "destructive", "success", "info"] as const;

function render(
  tone: (typeof tones)[number],
  role: "alert" | "status",
  extra: { className?: string } = {},
) {
  return renderToStaticMarkup(
    createElement(Notice, {
      tone,
      role,
      title: "A title",
      body: "A body",
      ...extra,
    }),
  );
}

describe("Notice", () => {
  it.each(tones)("draws the %s tone", (tone) => {
    const role = tone === "success" ? "status" : "alert";
    const markup = render(tone, role);
    expect(markup).toContain(`role="${role}"`);
    expect(markup).toContain("A title");
    expect(markup).toContain("A body");
    expect(markup.match(/<svg/g)).toHaveLength(1);
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain(`border-${tone}`);
    expect(markup).toContain(
      `color-mix(in_oklch,var(--${tone})_12%,var(--card))`,
    );
  });

  it("keeps the title and body in the text roles", () => {
    const markup = render("warning", "alert");
    expect(markup).toContain("text-foreground");
    expect(markup).toContain("text-muted-foreground");
  });

  it("merges a className in", () => {
    expect(render("info", "status", { className: "mt-4" })).toContain("mt-4");
  });

  it("is exported and brings its icon package", () => {
    expect(packageManifest.exports["./notice"]).toBe("./source/notice.tsx");
    expect(packageManifest.dependencies["lucide-react"]).toBe("catalog:");
  });
});
