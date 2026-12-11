import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

declare global {
  interface Env {
    /** Set by the OAuth provider on the request it hands to the default handler and the API handler. */
    OAUTH_PROVIDER?: OAuthHelpers;
  }
}
