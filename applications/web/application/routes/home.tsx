import { redirect } from "react-router";
import type { Route } from "./+types/home";
import { ownerIdContext, sessionEndedContext } from "../library/context.ts";

// A route with no component is a resource route, which answers errors as raw data instead of the
// root error boundary's page. The loader always redirects, so this never renders.
export default function Home() {
  return null;
}

export function loader({ context }: Route.LoaderArgs) {
  if (context.get(ownerIdContext) !== null) return redirect("/inbox");
  if (context.get(sessionEndedContext)) {
    return redirect("/sign-in?notice=session-ended");
  }
  return redirect("/sign-in");
}
