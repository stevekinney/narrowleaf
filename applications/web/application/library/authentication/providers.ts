import type { SignInProvider } from "./provider.ts";
import { developmentProvider } from "./providers/development.ts";

/** The passkey provider registers here when the sign-up issue lands, so until then its routes are 404. */
export function providerFor(name: string): SignInProvider | null {
  if (name === "development" && import.meta.env.DEV) return developmentProvider;
  return null;
}
