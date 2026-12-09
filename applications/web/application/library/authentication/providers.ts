import type { SignInProvider } from "./provider.ts";
import { developmentProvider } from "./providers/development.ts";
import { passkeyProvider } from "./providers/passkey.ts";

export function providerFor(name: string): SignInProvider | null {
  if (name === "passkey") return passkeyProvider;
  if (name === "development" && import.meta.env.DEV) return developmentProvider;
  return null;
}
