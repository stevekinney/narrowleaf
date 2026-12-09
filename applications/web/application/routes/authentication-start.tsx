import type { Route } from "./+types/authentication-start";
import { providerFor } from "../library/authentication/providers.ts";
import { notFound } from "../library/responses.ts";

export async function action({ request, params, context }: Route.ActionArgs) {
  const provider = providerFor(params.provider);
  if (provider === null) throw notFound(context);
  return await provider.start(request, context);
}

export function loader({ params, context }: Route.LoaderArgs) {
  if (providerFor(params.provider) === null) throw notFound(context);
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
