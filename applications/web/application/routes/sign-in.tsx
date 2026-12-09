import { redirect } from "react-router";
import type { Route } from "./+types/sign-in";
import { AuthenticationPage } from "../components/authentication-page.tsx";
import { PasskeySignIn } from "../components/passkey-sign-in.tsx";
import { noticeForQuery } from "../library/authentication/sign-in-notices.ts";
import { ownerIdContext } from "../library/context.ts";
import { safeReturnPath } from "../library/return-path.ts";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Sign in to Narrowleaf" }];
}

export function loader({ request, context }: Route.LoaderArgs) {
  const query = new URL(request.url).searchParams;
  const returnPath = query.get("return");
  if (context.get(ownerIdContext) !== null) {
    throw redirect(safeReturnPath(returnPath, request.url));
  }
  return {
    returnPath,
    showReturnFootnote:
      returnPath !== null &&
      safeReturnPath(returnPath, request.url) !== "/inbox",
    queryNotice: noticeForQuery(query.get("notice")),
  };
}

const returnFootnote =
  "You'll go back to the page you were on after you sign in.";
const linkClassName = "inline-flex min-h-11 items-center px-2 font-semibold";

function createAccountHrefFor(returnPath: string | null): string {
  return returnPath === null
    ? "/create-account"
    : `/create-account?return=${encodeURIComponent(returnPath)}`;
}

export default function SignIn({ loaderData }: Route.ComponentProps) {
  const { returnPath, showReturnFootnote, queryNotice } = loaderData;
  const createAccountHref = createAccountHrefFor(returnPath);
  return (
    <AuthenticationPage
      panelClassName="sm:border-border"
      footer={
        <>
          {showReturnFootnote ? (
            <p className="hidden max-w-104 text-center text-sm leading-normal text-muted-foreground sm:block">
              {returnFootnote}
            </p>
          ) : null}
          <p className="border-t border-border pt-3 text-center text-sm text-muted-foreground sm:hidden">
            New to Narrowleaf?{" "}
            <a href={createAccountHref} className={linkClassName}>
              Create an account
            </a>
          </p>
        </>
      }
    >
      <PasskeySignIn returnPath={returnPath} queryNotice={queryNotice} />
      {showReturnFootnote ? (
        <p className="text-sm leading-normal text-muted-foreground sm:hidden">
          {returnFootnote}
        </p>
      ) : null}
      <p className="hidden border-t border-border pt-5 text-center text-sm text-muted-foreground sm:block">
        New to Narrowleaf?{" "}
        <a href={createAccountHref} className={linkClassName}>
          Create an account
        </a>
      </p>
    </AuthenticationPage>
  );
}
