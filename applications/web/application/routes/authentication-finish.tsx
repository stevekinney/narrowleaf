import type { Route } from "./+types/authentication-finish";
import { completeSignIn } from "../library/authentication/sign-in.ts";
import { providerFor } from "../library/authentication/providers.ts";
import { notFound } from "../library/responses.ts";

type SignedIn = {
  setCookie: string;
  extraSetCookies: string[];
  redirectTo: string;
};

function signedInResponse(request: Request, signedIn: SignedIn): Response {
  const headers = new Headers({ "Set-Cookie": signedIn.setCookie });
  for (const cookie of signedIn.extraSetCookies) {
    headers.append("Set-Cookie", cookie);
  }
  if (request.headers.get("Accept")?.includes("application/json")) {
    return Response.json({ redirectTo: signedIn.redirectTo }, { headers });
  }
  headers.set("Location", signedIn.redirectTo);
  return new Response(null, { status: 303, headers });
}

// The one finish route for every provider (documentation/decisions/0005-passkeys-behind-a-provider-seam.md).
export async function action({ request, params, context }: Route.ActionArgs) {
  const provider = providerFor(params.provider);
  if (provider === null) throw notFound(context);
  const result = await provider.finish(request, context);
  if (result instanceof Response) return result;
  const returnPath = new URL(request.url).searchParams.get("return");
  const signedIn = await completeSignIn(result, context, {
    request,
    returnPath,
  });
  if ("error" in signedIn) throw notFound(context);
  return signedInResponse(request, signedIn);
}

export function loader({ params, context }: Route.LoaderArgs) {
  if (providerFor(params.provider) === null) throw notFound(context);
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
