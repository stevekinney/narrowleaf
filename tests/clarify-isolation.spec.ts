import { expect } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import {
  clarifyTo,
  focusLink,
  focusRows,
  meetup,
  venueAction,
} from "./support/clarify.ts";
import { capture, hydratedForm, idOf } from "./support/mark-done.ts";
import { signInAs } from "./support/sign-in.ts";
import {
  carryOtherId,
  expectRedirectTo,
  postNamingOther,
  sessionCookieOf,
  test,
  userIdOf,
  type Person,
} from "./support/two-people.ts";

const picnic = "Plan a picnic";

async function expectNoRows(person: Person, path: string) {
  await person.page.goto(path);
  await expect(person.page.getByText(venueAction)).toHaveCount(0);
  await expect(person.page.getByText(meetup)).toHaveCount(0);
  await expectNoSeriousViolations(person.page);
}

test("a second account can't clarify or complete the first account's capture or action", async ({
  pair,
}) => {
  const { alex, sam } = pair;
  await signInAs(alex.page, alex.name);
  await signInAs(sam.page, sam.name);
  const alexUserId = await userIdOf(alex.context);
  const samUserId = await userIdOf(sam.context);
  await carryOtherId(alex.context, samUserId);
  await carryOtherId(sam.context, alexUserId);
  await alex.page.goto("/inbox");
  await expect(alex.page.locator(hydratedForm)).toHaveCount(1);
  await capture(alex.page, meetup, picnic);
  const meetupId = await idOf(alex.page, meetup);
  const picnicId = await idOf(alex.page, picnic);
  await clarifyTo(alex.page, { original: meetup, action: venueAction });

  await test.step("Sam's pages hold nothing of Alex's", async () => {
    await expectNoRows(sam, "/focus");
    await expectNoRows(sam, "/inbox");
    await expectNoRows(sam, "/inbox/done");
  });

  await test.step("Sam can't open Alex's Clarify page for an open or a linked capture", async () => {
    for (const id of [meetupId, picnicId]) {
      const response = await sam.page.goto(`/inbox/${id}/clarify`);
      expect(response?.status()).toBe(404);
    }
  });

  await test.step("Sam can't clarify Alex's capture, as a document or as data", async () => {
    const form = { title: "Stolen action" };
    const victim = alexUserId;
    const asDocument = await postNamingOther({
      person: sam,
      path: `/inbox/${picnicId}/clarify`,
      form,
      ownerId: victim,
    });
    expect(asDocument.status()).toBe(404);
    const asData = await postNamingOther({
      person: sam,
      path: `/inbox/${picnicId}/clarify.data`,
      form,
      ownerId: victim,
    });
    expect(asData.status()).toBe(404);
    expect(await asData.text()).toContain("not-found");
  });

  await test.step("Sam can't complete Alex's action through Focus or Inbox, as a document or as data", async () => {
    const form = { intent: "complete", id: meetupId };
    const victim = alexUserId;
    for (const path of ["/focus", "/inbox"]) {
      const asDocument = await postNamingOther({
        person: sam,
        path,
        form,
        ownerId: victim,
      });
      expectRedirectTo(asDocument, path);
      const asData = await postNamingOther({
        person: sam,
        path: `${path}.data`,
        form,
        ownerId: victim,
      });
      expect(asData.status()).toBe(404);
      expect(await asData.text()).toContain("not-found");
    }
  });

  await test.step("Alex's own stale completion of a linked capture is refused and changes nothing", async () => {
    const form = { intent: "complete", id: meetupId };
    const own = alexUserId;
    const asDocument = await postNamingOther({
      person: alex,
      path: "/inbox",
      form,
      ownerId: own,
    });
    expectRedirectTo(asDocument, "/inbox");
    const asData = await postNamingOther({
      person: alex,
      path: "/inbox.data",
      form,
      ownerId: own,
    });
    expect(asData.status()).toBe(404);
    expect(await asData.text()).toContain("not-found");
  });

  await test.step("A cookie with Alex's user id and Sam's session opens none of it", async () => {
    const samCookie = await sessionCookieOf(sam.context);
    const [, sessionId = "", secret = ""] = samCookie.value.split(".");
    await sam.context.addCookies([
      { ...samCookie, value: `${alexUserId}.${sessionId}.${secret}` },
    ]);
    for (const path of ["/focus", `/inbox/${picnicId}/clarify`]) {
      await sam.page.goto(path);
      expect(new URL(sam.page.url()).pathname).toBe("/sign-in");
    }
    const origin = new URL(sam.page.url()).origin;
    const forged = await sam.page.request.post(`/inbox/${picnicId}/clarify`, {
      form: { title: "Forged action" },
      headers: { Origin: origin },
      maxRedirects: 0,
    });
    expect(forged.status()).toBe(302);
    expect(new URL(forged.headers().location ?? "", origin).pathname).toBe(
      "/sign-in",
    );
    const forgedComplete = await sam.page.request.post("/focus", {
      form: { intent: "complete", id: meetupId },
      headers: { Origin: origin },
      maxRedirects: 0,
    });
    expect(forgedComplete.status()).toBe(302);
  });

  await test.step("Alex's data is exactly as it was, and Sam's is empty", async () => {
    await alex.page.goto("/focus");
    await expect(focusRows(alex.page)).toHaveCount(1);
    await expect(focusRows(alex.page)).toContainText(venueAction);
    await expectNoSeriousViolations(alex.page);
    await alex.page.goto("/inbox");
    await expect(
      alex.page.getByRole("checkbox", { name: picnic, exact: true }),
    ).toBeVisible();
    await expect(alex.page.getByText(meetup)).toHaveCount(0);
    await alex.page.goto("/inbox/done");
    await expect(alex.page.getByText("Nothing done yet")).toBeVisible();
    await signInAs(sam.page, sam.name);
    await sam.page.goto("/focus");
    await expect(sam.page.getByText("No next actions")).toBeVisible();
    await expect(focusLink(sam.page)).toHaveAttribute("aria-current", "page");
  });
});
