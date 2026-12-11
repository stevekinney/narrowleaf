import { userForId } from "../authentication/sign-in.ts";

/** The properties the OAuth provider stores, encrypted, with every grant it issues. */
export type GrantProperties = { ownerId: string; applicationGrantId: string };

const identifierPattern = /^[0-9a-f-]{36}$/;

export function parseGrantProperties(value: unknown): GrantProperties | null {
  if (typeof value !== "object" || value === null) return null;
  const ownerId: unknown = Reflect.get(value, "ownerId");
  const applicationGrantId: unknown = Reflect.get(value, "applicationGrantId");
  if (typeof ownerId !== "string" || !identifierPattern.test(ownerId)) {
    return null;
  }
  if (
    typeof applicationGrantId !== "string" ||
    !identifierPattern.test(applicationGrantId)
  ) {
    return null;
  }
  return { ownerId, applicationGrantId };
}

/**
 * The MCP side of the authorization rule in documentation/decisions/0004-durable-object-per-person.md:
 * the owner comes only from the provider-verified grant properties, never from tool input, and this
 * is the one place an MCP call picks an owner's object.
 */
export type OwnerResolver = (
  environment: Env,
  properties: GrantProperties,
) => ReturnType<typeof userForId>;

export const resolveOwnerFromGrant: OwnerResolver = (environment, properties) =>
  userForId(environment, properties.ownerId);
