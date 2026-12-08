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
  expect(html).toContain('href="/"');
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

test("errorPageContent has the exact copy", () => {
  expect(errorPageContent[404].heading).toBe("We couldn't find that");
  expect(errorPageContent[403].heading).toBe(
    "That request didn't come from Narrowleaf",
  );
  expect(errorPageContent[500].body).toBe(
    "Your tasks are safe. This page couldn't load, so try again in a moment.",
  );
  expect(errorPageContent[429].body).toBe(
    "That's a lot of requests in a short time. Wait a minute, then try again.",
  );
  expect(errorPageContent[503].body).toBe(
    "We're not taking requests right now. Nothing you've captured is lost. Check back shortly.",
  );
  expect(errorPageContent[404].body).toBe(
    "The page or task may have been completed, or the link is wrong. Tasks only ever show up for the person who captured them.",
  );
  expect(errorPageContent[403].body).toBe(
    "For your safety we only accept changes made from this site. Go back to your Inbox and try again from there.",
  );
});

test("hasRequestId", () => {
  expect(hasRequestId("abc")).toBe(false);
  expect(hasRequestId(undefined)).toBe(false);
  expect(hasRequestId({})).toBe(false);
  expect(hasRequestId({ requestId: 1 })).toBe(false);
  expect(hasRequestId({ requestId: "abc" })).toBe(true);
});
