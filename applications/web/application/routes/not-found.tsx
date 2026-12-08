import type { Route } from "./+types/not-found";
import { notFound } from "../library/responses.ts";

// A route with no component is a resource route, which answers errors as raw data instead of the
// root error boundary's page. The loader and action always throw, so this never renders.
export default function NotFound() {
  return null;
}

export function loader({ context }: Route.LoaderArgs): never {
  throw notFound(context);
}

export function action({ context }: Route.ActionArgs): never {
  throw notFound(context);
}
