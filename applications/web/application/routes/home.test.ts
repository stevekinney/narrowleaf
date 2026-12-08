import { exports } from "cloudflare:workers";
import { expect, test } from "vitest";

test("the home page renders its heading", async () => {
  const response = await exports.default.fetch("http://example.com/");
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("<h1>Narrowleaf</h1>");
});
