import { env as environment } from "cloudflare:workers";

function bound(target: object, property: string | symbol): unknown {
  const value: unknown = Reflect.get(target, property);
  return typeof value === "function" ? value.bind(target) : value;
}

/**
 * The test environment with some bindings replaced, such as `NARROWLEAF_INVITE_CODE` or the rate
 * limiter. A key that is present with the value `undefined` hides the real binding.
 */
export function environmentWith(
  overrides: Record<string, unknown>,
): Cloudflare.Env {
  return new Proxy(environment, {
    get(target, property) {
      if (typeof property === "string" && property in overrides) {
        return overrides[property];
      }
      return bound(target, property);
    },
  });
}
