import type { NewPasskey } from "@narrowleaf/storage/owner-store";
import type { RouterContextProvider } from "react-router";

export type VerifiedIdentity = {
  provider: string;
  subject: string;
  displayName: string;
  timeZone: string;
  newUser?: { userId: string };
  passkey?: NewPasskey;
};

// documentation/decisions/0005-passkeys-behind-a-provider-seam.md. A `Response` returned from
// `finish` is a failure, and the route sends it unchanged.
export type SignInProvider = {
  name: string;
  start(
    request: Request,
    context: Readonly<RouterContextProvider>,
  ): Promise<Response>;
  finish(
    request: Request,
    context: Readonly<RouterContextProvider>,
  ): Promise<VerifiedIdentity | Response>;
};
