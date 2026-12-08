import { RouterContextProvider } from "react-router";
import { expect, test } from "vitest";
import { requestIdContext } from "../context.ts";
import { requestIdMiddleware } from "./request-id.ts";

async function idSeenByNext(request: Request): Promise<string | undefined> {
  const context = new RouterContextProvider();
  let seen: string | undefined;
  await requestIdMiddleware(
    {
      request,
      url: new URL(request.url),
      pattern: "/",
      params: {},
      context,
    },
    () => {
      seen = context.get(requestIdContext);
      return Promise.resolve(new Response("ok"));
    },
  );
  return seen;
}

test("the cf-ray header is the request id, set before next runs", async () => {
  const request = new Request("http://example.com/", {
    headers: { "cf-ray": "8f3a91c24be7aa01-IAD" },
  });
  expect(await idSeenByNext(request)).toBe("8f3a91c24be7aa01-IAD");
});

test("without the header the id is a UUID", async () => {
  const seen = await idSeenByNext(new Request("http://example.com/"));
  expect(seen).toMatch(/^[0-9a-f-]{36}$/);
});
