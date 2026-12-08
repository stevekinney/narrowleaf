import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";

describe("target sizes", () => {
  it("gives the default Button 44 px on a phone and 36 px from md up", () => {
    const markup = renderToStaticMarkup(createElement(Button, null, "Save"));
    expect(markup).toContain("min-h-11");
    expect(markup).toContain("md:min-h-9");
  });

  it("gives the Input 44 px", () => {
    expect(renderToStaticMarkup(createElement(Input))).toContain("min-h-11");
  });
});
