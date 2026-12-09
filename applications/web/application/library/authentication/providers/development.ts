import { normalizeDisplayName } from "@narrowleaf/domain/normalize-display-name";
import { normalizeTimeZone } from "@narrowleaf/domain/time-zone";
import { redirect } from "react-router";
import type { SignInProvider, VerifiedIdentity } from "../provider.ts";

// Local development only, and exempt from the sign-in rate limiter
// (documentation/decisions/0042-adopt-the-development-user-on-named-local-hosts.md, 0016).
const signInPath = "/sign-in/development";
const typedNameGraphemes = 200;

function returnParameter(request: Request): string | null {
  return new URL(request.url).searchParams.get("return");
}

function withReturn(parameters: URLSearchParams, request: Request): string {
  const returnPath = returnParameter(request);
  if (returnPath !== null) parameters.set("return", returnPath);
  const query = parameters.toString();
  return query === "" ? signInPath : `${signInPath}?${query}`;
}

function firstGraphemes(text: string, count: number): string {
  const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return [...segments.segment(text)]
    .slice(0, count)
    .map((part) => part.segment)
    .join("");
}

/** Back to the form with the error and the typed name, so a person without JavaScript keeps their work. */
function rejectName(
  request: Request,
  error: "empty" | "too-long",
  typed: string,
): Response {
  const parameters = new URLSearchParams({ error });
  const trimmed = typed.trim();
  if (trimmed !== "") {
    parameters.set("name", firstGraphemes(trimmed, typedNameGraphemes));
  }
  return redirect(withReturn(parameters, request), 303);
}

function textField(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export const developmentProvider: SignInProvider = {
  name: "development",

  start(request) {
    return Promise.resolve(
      redirect(withReturn(new URLSearchParams(), request), 303),
    );
  },

  async finish(request): Promise<VerifiedIdentity | Response> {
    const form = await request.formData();
    const typed = textField(form, "name");
    const name = normalizeDisplayName(typed);
    if (!name.ok) return rejectName(request, name.error, typed);
    return {
      provider: "development",
      subject: name.displayName,
      displayName: name.displayName,
      timeZone: normalizeTimeZone(textField(form, "timeZone")),
      newUser: { userId: crypto.randomUUID() },
    };
  },
};
