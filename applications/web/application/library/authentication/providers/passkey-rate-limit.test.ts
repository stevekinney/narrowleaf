import { describe, expect, it } from "vitest";
import {
  address,
  bodyOf,
  defaultBody,
  expectFailure,
  failureOf,
  finishRequest,
  provider,
  signUpFields,
  startRequest,
} from "../../../../test-support/passkey-requests.ts";

describe("the sign-in rate limit", () => {
  /** Allows three calls per key, then refuses. The real limiter's ten a minute is in the wrangler grep. */
  function limiter() {
    const calls = new Map<string, number>();
    return {
      limit({ key }: { key: string }) {
        const count = (calls.get(key) ?? 0) + 1;
        calls.set(key, count);
        return Promise.resolve({ success: count <= 3 });
      },
    };
  }

  async function startStatuses(count: number, key: string) {
    const limited = provider({ SIGN_IN_RATE_LIMITER: limiter() });
    const statuses: number[] = [];
    for (let call = 0; call < count; call += 1) {
      const response = await limited.start(startRequest(signUpFields, key));
      statuses.push(response.status);
    }
    return { statuses, limited };
  }

  it("answers the fourth start from one address with 429", async () => {
    const { statuses } = await startStatuses(4, address());
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it("carries Retry-After and the code", async () => {
    const key = address();
    const { limited } = await startStatuses(3, key);
    const response = await limited.start(startRequest(signUpFields, key));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(await bodyOf(response)).toMatchObject({
      error: "rate_limited",
      retryAfterSeconds: 60,
    });
  });

  it("gives another address its own allowance", async () => {
    const key = address();
    const { limited } = await startStatuses(4, key);
    const other = await limited.start(startRequest(signUpFields, address()));
    expect(other.status).toBe(200);
  });

  it("counts a finish against the same allowance", async () => {
    const key = address();
    const { limited } = await startStatuses(2, key);
    const finish = async () =>
      failureOf(
        await limited.finish(
          finishRequest(defaultBody, { clientAddress: key }),
        ),
      );
    await expectFailure(await finish(), 400, "attempt_missing");
    await expectFailure(await finish(), 429, "rate_limited");
  });
});
