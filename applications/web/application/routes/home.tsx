import { redirect } from "react-router";
import type { Route } from "./+types/home";
import { ownerIdContext, sessionEndedContext } from "../library/context.ts";

// No component: `/` only decides where to send the visitor.
export function loader({ context }: Route.LoaderArgs) {
  if (context.get(ownerIdContext) !== null) return redirect("/inbox");
  if (context.get(sessionEndedContext)) {
    return redirect("/sign-in?notice=session-ended");
  }
  return redirect("/sign-in");
}
