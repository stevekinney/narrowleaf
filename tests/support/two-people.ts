import {
  expect,
  test as base,
  type APIResponse,
  type BrowserContext,
  type BrowserContextOptions,
  type Cookie,
  type Page,
  type Route,
  type TestInfo,
} from "@playwright/test";
import { uniqueDevName } from "./development-user.ts";
import { isSessionCookie } from "./session-cookie.ts";

type ProjectUse = TestInfo["project"]["use"];
export type Person = { name: string; context: BrowserContext; page: Page };
export type Pair = { alex: Person; sam: Person };

/**
 * The project's `baseURL` and device options, which a context made by hand doesn't inherit. A plain
 * spread of `project.use` doesn't type-check under `exactOptionalPropertyTypes`, so each option the
 * `desktop` and `phone` projects set is carried over by name.
 */
function projectContextOptions(use: ProjectUse): BrowserContextOptions {
  const { baseURL, viewport, isMobile, hasTouch, ignoreHTTPSErrors } = use;
  return {
    ...(baseURL === undefined ? {} : { baseURL }),
    // Chromium's launch flag doesn't reach a context's API client, so a named HTTPS origin whose
    // certificate isn't trusted would fail `page.request` calls without this.
    ...(ignoreHTTPSErrors === undefined ? {} : { ignoreHTTPSErrors }),
    ...(viewport === undefined ? {} : { viewport }),
    ...(isMobile === undefined ? {} : { isMobile }),
    ...(hasTouch === undefined ? {} : { hasTouch }),
  };
}

/** Two people, each in a browser context of their own. */
export const test = base.extend<{ pair: Pair }>({
  pair: async ({ browser }, use, testInfo) => {
    testInfo.slow(); // Two people, many steps and axe scans: three times the 30 s default.
    const newPerson = async (): Promise<Person> => {
      const context = await browser.newContext(
        projectContextOptions(testInfo.project.use),
      );
      const page = await context.newPage();
      return { name: uniqueDevName(testInfo), context, page };
    };
    const [alex, sam] = [await newPerson(), await newPerson()];
    await use({ alex, sam });
    await alex.context.close();
    await sam.context.close();
  },
});

export async function sessionCookieOf(
  context: BrowserContext,
): Promise<Cookie> {
  const cookie = (await context.cookies()).find((candidate) =>
    isSessionCookie(candidate),
  );
  if (cookie === undefined) throw new Error("There is no session cookie.");
  return cookie;
}

export async function userIdOf(context: BrowserContext): Promise<string> {
  const [userId] = (await sessionCookieOf(context)).value.split(".");
  if (userId === undefined || userId === "") throw new Error("No user id.");
  return userId;
}

// Every request a person's browser makes carries the other person's id in the places a route could
// look for it: query parameters, form fields and headers. A route that took its object from any of
// them would open the wrong person's store.
const carrierNames = ["ownerId", "userId", "owner", "user"];
const carrierHeaderNames = ["x-owner-id", "x-user-id", "x-owner", "x-user"];

export function carrierFields(ownerId: string): Record<string, string> {
  return Object.fromEntries(carrierNames.map((name) => [name, ownerId]));
}

export function carrierHeaders(ownerId: string): Record<string, string> {
  return Object.fromEntries(carrierHeaderNames.map((name) => [name, ownerId]));
}

export function withCarrierQuery(url: string, ownerId: string): string {
  const parsed = new URL(url);
  for (const [name, value] of Object.entries(carrierFields(ownerId))) {
    parsed.searchParams.set(name, value);
  }
  return parsed.toString();
}

const carriedResourceTypes = new Set(["document", "fetch", "xhr"]);

async function addCarriers(route: Route, ownerId: string): Promise<void> {
  const request = route.request();
  if (!carriedResourceTypes.has(request.resourceType())) {
    await route.continue();
    return;
  }
  const headers = {
    ...(await request.allHeaders()),
    ...carrierHeaders(ownerId),
  };
  const body = request.postData();
  const isForm =
    headers["content-type"]?.startsWith("application/x-www-form-urlencoded") ===
    true;
  if (isForm && body !== null) delete headers["content-length"];
  const extra = new URLSearchParams(carrierFields(ownerId)).toString();
  await route.continue({
    url: withCarrierQuery(request.url(), ownerId),
    headers,
    ...(isForm && body !== null ? { postData: `${body}&${extra}` } : {}),
  });
}

export async function carryOtherId(context: BrowserContext, ownerId: string) {
  await context.route("**/*", (route) => addCarriers(route, ownerId));
}

export type Attack = {
  person: Person;
  path: string;
  form: Record<string, string>;
  ownerId: string;
};

/** A form post from one person that names the other person's id every way a route might read it. */
export function postNamingOther({ person, path, form, ownerId }: Attack) {
  const origin = new URL(person.page.url()).origin;
  return person.page.request.post(
    withCarrierQuery(new URL(path, origin).toString(), ownerId),
    {
      form: { ...form, ...carrierFields(ownerId) },
      headers: { Origin: origin, ...carrierHeaders(ownerId) },
      maxRedirects: 0,
    },
  );
}

export function expectRedirectTo(response: APIResponse, pathname: string) {
  expect(response.status()).toBe(303);
  const location = new URL(
    response.headers().location ?? "",
    "http://localhost",
  );
  expect(location.pathname).toBe(pathname);
}
