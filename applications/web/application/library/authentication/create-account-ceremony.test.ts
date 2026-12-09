import type { RegistrationResponseJSON } from "@simplewebauthn/browser";
import { describe, expect, it } from "vitest";
import { runCreateAccountCeremony } from "./create-account-ceremony.ts";

const options = {
  challenge: "challenge",
  rp: { name: "Narrowleaf", id: "example.com" },
  user: { id: "id", name: "Alex", displayName: "Alex" },
  pubKeyCredParams: [{ type: "public-key", alg: -7 }],
};

const registration: RegistrationResponseJSON = {
  id: "credential",
  rawId: "credential",
  type: "public-key",
  clientExtensionResults: {},
  response: { clientDataJSON: "a", attestationObject: "b" },
};

type Call = { url: string; init: RequestInit };

function json(body: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

function stubs(...responses: (Response | Error)[]) {
  const calls: Call[] = [];
  return {
    calls,
    fetch: (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const next = responses.shift();
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(next ?? new Response(null, { status: 500 }));
    },
    startRegistration: () => Promise.resolve(registration),
  };
}

function run(
  dependencies: ReturnType<typeof stubs>,
  returnPath: string | null = null,
) {
  const form = new FormData();
  form.set("displayName", "Alex");
  return runCreateAccountCeremony(
    { form, inviteCode: "code", returnPath },
    dependencies,
  );
}

const started = () => json({ options });

describe("the start request", () => {
  it("posts the form as JSON-accepting and goes on to the prompt", async () => {
    const dependencies = stubs(started(), json({ redirectTo: "/inbox" }));
    await run(dependencies);
    expect(dependencies.calls[0]?.url).toBe("/auth/passkey/start");
    expect(dependencies.calls[0]?.init.method).toBe("POST");
    expect(dependencies.calls[0]?.init.headers).toEqual({
      Accept: "application/json",
    });
    expect(dependencies.calls[0]?.init.body).toBeInstanceOf(FormData);
  });

  it("maps a 422 to field errors", async () => {
    const fieldErrors = { inviteCode: "No." };
    const result = await run(stubs(json({ fieldErrors, values: {} }, 422)));
    expect(result).toEqual({ status: "field-errors", fieldErrors });
  });

  it.each([
    ["2", 2],
    ["3600", 3600],
    ["3601", 60],
    ["0", 60],
    ["soon", 60],
    ["1.5", 60],
    [null, 60],
  ])("reads Retry-After %s as %s seconds on a 429", async (header, seconds) => {
    const headers: HeadersInit =
      header === null ? {} : { "Retry-After": header };
    const result = await run(
      stubs(json({ error: "rate_limited" }, 429, headers)),
    );
    expect(result).toEqual({
      status: "failed",
      reason: "rate-limited",
      retryAfterSeconds: seconds,
    });
  });

  it("treats any other status, a bad body and a dropped connection as a server error", async () => {
    const serverError = { status: "failed", reason: "server-error" };
    expect(await run(stubs(new Response(null, { status: 503 })))).toEqual(
      serverError,
    );
    expect(await run(stubs(new Response("<html>", { status: 200 })))).toEqual(
      serverError,
    );
    expect(await run(stubs(json({ options: {} })))).toEqual(serverError);
    expect(await run(stubs(new TypeError("Failed to fetch")))).toEqual(
      serverError,
    );
  });
});

describe("the passkey prompt", () => {
  it("maps NotAllowedError to a closed prompt", async () => {
    const dependencies = {
      ...stubs(started()),
      startRegistration: () =>
        Promise.reject(new DOMException("", "NotAllowedError")),
    };
    expect(await run(dependencies)).toEqual({
      status: "failed",
      reason: "prompt-closed",
    });
  });

  it("maps any other error to a server error", async () => {
    const dependencies = {
      ...stubs(started()),
      startRegistration: () => Promise.reject(new Error("boom")),
    };
    expect(await run(dependencies)).toEqual({
      status: "failed",
      reason: "server-error",
    });
  });
});

describe("the finish request", () => {
  it("signs up on a 200", async () => {
    const dependencies = stubs(started(), json({ redirectTo: "/inbox/done" }));
    expect(await run(dependencies)).toEqual({
      status: "signed-up",
      redirectTo: "/inbox/done",
    });
    const finish = dependencies.calls[1];
    expect(finish?.init.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    expect(finish?.init.body).toBe(
      JSON.stringify({
        purpose: "sign-up",
        inviteCode: "code",
        response: registration,
      }),
    );
  });

  it("carries the return path on the URL, or nothing", async () => {
    const withReturn = stubs(started(), json({ redirectTo: "/inbox" }));
    await run(withReturn, "/inbox");
    expect(withReturn.calls[1]?.url).toBe(
      "/auth/passkey/finish?return=%2Finbox",
    );
    const without = stubs(started(), json({ redirectTo: "/inbox" }));
    await run(without, null);
    expect(without.calls[1]?.url).toBe("/auth/passkey/finish");
  });

  it("maps a 422 with an invite error to field errors", async () => {
    const fieldErrors = { inviteCode: "No." };
    const result = await run(
      stubs(started(), json({ fieldErrors, values: {} }, 422)),
    );
    expect(result).toEqual({ status: "field-errors", fieldErrors });
  });

  it("maps a 429 to a wait", async () => {
    const result = await run(
      stubs(
        started(),
        json({ error: "rate_limited" }, 429, { "Retry-After": "2" }),
      ),
    );
    expect(result).toEqual({
      status: "failed",
      reason: "rate-limited",
      retryAfterSeconds: 2,
    });
  });

  it.each([
    ["verification_failed", "prompt-closed"],
    ["attempt_expired", "attempt-ended"],
    ["attempt_missing", "attempt-ended"],
    ["unknown_credential", "server-error"],
  ])("maps a 400 %s to %s", async (error, reason) => {
    const result = await run(stubs(started(), json({ error }, 400)));
    expect(result).toEqual({ status: "failed", reason });
  });

  it("maps a 500 with no body and a dropped connection to a server error", async () => {
    const serverError = { status: "failed", reason: "server-error" };
    expect(
      await run(stubs(started(), new Response(null, { status: 500 }))),
    ).toEqual(serverError);
    expect(
      await run(stubs(started(), new TypeError("Failed to fetch"))),
    ).toEqual(serverError);
  });
});
