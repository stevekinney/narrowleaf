import { describe, expect, it } from "vitest";
import {
  brokenLinks,
  componentRequirements,
  exportRequirements,
  missingRequirements,
  routeRequirements,
  unknownImports,
  type RouteEntry,
} from "./readme-rules.ts";

const routes: RouteEntry[] = [
  { file: "routes/home.tsx", index: true },
  {
    file: "routes/signed-in.tsx",
    children: [
      { file: "routes/inbox.tsx", path: "inbox" },
      { file: "routes/done.tsx", path: "inbox/done" },
    ],
  },
  { file: "routes/not-found.tsx", path: "*" },
];

describe("routeRequirements", () => {
  it("asks for every file, and for the URL of every route that has one", () => {
    const texts = routeRequirements(routes).map(({ text }) => text);
    expect(texts).toEqual([
      "](home.tsx)",
      "`/`",
      "](signed-in.tsx)",
      "](inbox.tsx)",
      "`/inbox`",
      "](done.tsx)",
      "`/inbox/done`",
      "](not-found.tsx)",
      "`*`",
    ]);
  });

  it("joins a child's path onto its parent's", () => {
    const nested: RouteEntry[] = [
      {
        file: "routes/settings.tsx",
        path: "settings",
        children: [{ file: "routes/billing.tsx", path: "billing" }],
      },
    ];
    expect(routeRequirements(nested).map(({ text }) => text)).toContain(
      "`/settings/billing`",
    );
  });
});

describe("missingRequirements", () => {
  it("names a route the README forgot", () => {
    const readme = "| `/inbox` | [`inbox.tsx`](inbox.tsx) |";
    const problems = missingRequirements(
      readme,
      routeRequirements([
        { file: "routes/inbox.tsx", path: "inbox" },
        { file: "routes/profile.tsx", path: "profile" },
      ]),
    );
    expect(problems).toHaveLength(2);
    expect(problems.join("\n")).toContain("profile.tsx");
    expect(problems.join("\n")).toContain("/profile");
  });

  it("passes when everything is written", () => {
    const readme = "[`inbox.tsx`](inbox.tsx) `/inbox`";
    expect(
      missingRequirements(
        readme,
        routeRequirements([{ file: "routes/inbox.tsx", path: "inbox" }]),
      ),
    ).toEqual([]);
  });
});

describe("componentRequirements", () => {
  it("skips tests, other files and the README itself", () => {
    const texts = componentRequirements([
      "README.md",
      "capture-form.tsx",
      "capture-form.test.tsx",
      "use-settled-submission.ts",
      "snapshot.png",
    ]).map(({ text }) => text);
    expect(texts).toEqual([
      "](capture-form.tsx)",
      "](use-settled-submission.ts)",
    ]);
  });
});

describe("exports", () => {
  const exportsMap = {
    "./button": "./source/ui/button.tsx",
    "./notice": "./source/notice.tsx",
  };

  it("asks for each import path and its source link", () => {
    const texts = exportRequirements("@narrowleaf/components", exportsMap).map(
      ({ text }) => text,
    );
    expect(texts).toEqual([
      "`@narrowleaf/components/button`",
      "](source/ui/button.tsx)",
      "`@narrowleaf/components/notice`",
      "](source/notice.tsx)",
    ]);
  });

  it("flags an import the package no longer exports", () => {
    const readme =
      "`@narrowleaf/components/button` `@narrowleaf/components/card` `@narrowleaf/components`";
    expect(
      unknownImports(readme, "@narrowleaf/components", exportsMap),
    ).toEqual(["The import @narrowleaf/components/card is not exported."]);
  });
});

describe("brokenLinks", () => {
  const present = new Set(["/here/a.tsx", "/here/../decisions/0003.md"]);
  const exists = (target: string) => present.has(target);

  it("reports a relative link to a missing file once", () => {
    const readme = "[a](a.tsx) [b](b.tsx) [b again](b.tsx#top)";
    expect(brokenLinks(readme, "/here", exists)).toEqual([
      "The link to b.tsx points at nothing.",
    ]);
  });

  it("ignores web links, mail links and in-page anchors", () => {
    const readme = "[x](https://example.com) [y](mailto:a@b.c) [z](#section)";
    expect(brokenLinks(readme, "/here", exists)).toEqual([]);
  });

  it("follows links that climb out of the folder", () => {
    expect(brokenLinks("[r](../decisions/0003.md)", "/here", exists)).toEqual(
      [],
    );
  });
});
