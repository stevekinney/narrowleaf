import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BrandMark } from "./brand-mark.tsx";

describe("BrandMark", () => {
  it("draws two paths, hides the mark and names the wordmark", () => {
    const markup = renderToStaticMarkup(createElement(BrandMark));
    expect(markup.match(/<path/g)).toHaveLength(2);
    expect(markup).toContain("Narrowleaf");
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('width="22"');
  });

  it("takes a mark size", () => {
    const markup = renderToStaticMarkup(
      createElement(BrandMark, { markSize: 28 }),
    );
    expect(markup).toContain('width="28"');
  });
});
