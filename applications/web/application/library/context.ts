import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { User } from "@narrowleaf/storage/user";
import { createContext } from "react-router";

export const cloudflareContext = createContext<{
  environment: Env;
  executionContext: ExecutionContext;
}>();

export const requestIdContext = createContext<string>();

/** The OAuth provider's helpers, or `null` when MCP is off. Tests can supply their own. */
export const oauthContext = createContext<OAuthHelpers | null>(null);

export const ownerIdContext = createContext<string | null>(null);

export const userContext = createContext<DurableObjectStub<User> | null>(null);

export const sessionEndedContext = createContext<boolean>(false);

/** The id of the verified session behind this request, or `null` when there is none (the development user has no session). */
export const sessionIdContext = createContext<string | null>(null);
