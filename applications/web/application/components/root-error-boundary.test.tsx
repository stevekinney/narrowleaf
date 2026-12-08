import { renderToReadableStream } from "react-dom/server";
import {
  createStaticHandler,
  createStaticRouter,
  data,
  StaticRouterProvider,
} from "react-router";
import type { RouteObject } from "react-router";
import { expect, test } from "vitest";
import { errorPageContent } from "../library/error-page-content.ts";
import { hasRequestId, RootErrorBoundary } from "./root-error-boundary.tsx";

async function render(
  childLoader: () => never,
  rootLoader: () => { requestId: string } = () => ({ requestId: "none" }),
): Promise<string> {
  const routes: RouteObject[] = [
    {
      id: "root",
      path: "/",
      loader: rootLoader,
      ErrorBoundary: RootErrorBoundary,
      children: [{ index: true, loader: childLoader }],
    },
  ];
  const context = await createStaticHandler(routes).query(
    new Request("http://example.com/"),
  );
  if (context instanceof Response) throw context;
  const stream = await renderToReadableStream(
    <StaticRouterProvider
      router={createStaticRouter(routes, context)}
      context={context}
      hydrate={false}
    />,
  );
  return (await new Response(stream).text()).replaceAll("&#x27;", "'");
}

/** The `href` of the anchor whose text is `label`, or undefined. */
function actionLink(html: string, label: string): string | undefined {
  for (const [, attributes, text] of html.matchAll(
    /<a ([^>]*)>([^<]*)<\/a>/g,
  )) {
    const href = /href="([^"]*)"/.exec(attributes ?? "")?.[1];
    if (text === label) return href;
  }
  return undefined;
}

function throwing(value: unknown): () => never {
  return () => {
    throw value;
  };
}

test("a thrown 429 shows its page, a reload link and no reference", async () => {
  const html = await render(
    throwing(data({ requestId: "abc1" }, { status: 429 })),
  );
  expect(html).toContain(errorPageContent[429].heading);
  expect(html).toContain(errorPageContent[429].body);
  expect(actionLink(html, "Try again")).toBe("/");
  expect(html).not.toContain("mention this reference");
});

test("a thrown 500 with an id shows the reference", async () => {
  const html = await render(
    throwing(data({ requestId: "8f3a91c24be7aa01-IAD" }, { status: 500 })),
  );
  expect(html).toContain(errorPageContent[500].heading);
  expect(html).toContain(errorPageContent[500].body);
  expect(html).toContain("<code>req 8f3a-91c2-4be7</code>");
});

test("a plain Error uses the root loader's id", async () => {
  const html = await render(throwing(new Error("boom")), () => ({
    requestId: "2c7104ad9e10",
  }));
  expect(html).toContain(errorPageContent[500].heading);
  expect(html).toContain("req 2c71-04ad-9e10");
});

test("a 405 shows the 500 page, with the root loader's id", async () => {
  const html = await render(
    throwing(data("Method Not Allowed", { status: 405 })),
    () => ({ requestId: "2c7104ad9e10" }),
  );
  expect(html).toContain(errorPageContent[500].heading);
  expect(html).toContain(">500<");
  expect(html).toContain("req 2c71-04ad-9e10");
});

test("a thrown 503 shows the 503 page", async () => {
  const html = await render(
    throwing(data({ requestId: "abc1" }, { status: 503 })),
  );
  expect(html).toContain(errorPageContent[503].heading);
  expect(html).toContain("<code>req abc1</code>");
});

const copy = [
  {
    status: 500,
    heading: "Something went wrong on our side",
    body: "Your tasks are safe. This page couldn't load, so try again in a moment.",
    actionLabel: "Try again",
    actionPath: "/",
    reference: true,
  },
  {
    status: 404,
    heading: "We couldn't find that",
    body: "The page or task may have been completed, or the link is wrong. Tasks only ever show up for the person who captured them.",
    actionLabel: "Go to your Inbox",
    actionPath: "/inbox",
    reference: false,
  },
  {
    status: 503,
    heading: "Narrowleaf is unavailable",
    body: "We're not taking requests right now. Nothing you've captured is lost. Check back shortly.",
    actionLabel: "Try again",
    actionPath: "/",
    reference: true,
  },
  {
    status: 403,
    heading: "That request didn't come from Narrowleaf",
    body: "For your safety we only accept changes made from this site. Go back to your Inbox and try again from there.",
    actionLabel: "Go to your Inbox",
    actionPath: "/inbox",
    reference: false,
  },
  {
    status: 429,
    heading: "Slow down a little",
    body: "That's a lot of requests in a short time. Wait a minute, then try again.",
    actionLabel: "Try again",
    actionPath: "/",
    reference: false,
  },
] as const;

test.each(copy)(
  "the $status page has exactly its copy, action and reference",
  async ({ status, heading, body, actionLabel, actionPath, reference }) => {
    const html = await render(
      throwing(data({ requestId: "8f3a91c24be7aa01-IAD" }, { status })),
    );
    expect(html).toContain(`>${String(status)}</span>`);
    expect(html).toContain(`>${heading}</h1>`);
    expect(html).toContain(`>${body}</p>`);
    expect(actionLink(html, actionLabel)).toBe(actionPath);
    expect(html.includes("<code>req 8f3a-91c2-4be7</code>")).toBe(reference);
    expect(errorPageContent[status]).toMatchObject({
      heading,
      body,
      actionLabel,
      showReference: reference,
    });
  },
);

test("hasRequestId", () => {
  expect(hasRequestId("abc")).toBe(false);
  expect(hasRequestId(undefined)).toBe(false);
  expect(hasRequestId({})).toBe(false);
  expect(hasRequestId({ requestId: 1 })).toBe(false);
  expect(hasRequestId({ requestId: "abc" })).toBe(true);
});
