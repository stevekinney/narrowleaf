import { redirect } from "react-router";
import type { Route } from "./+types/create-account";
import {
  CreateAccountForm,
  passkeyAddressFootnote,
} from "../components/create-account-form.tsx";
import { AuthenticationPage } from "../components/authentication-page.tsx";
import { ownerIdContext } from "../library/context.ts";
import { safeReturnPath } from "../library/return-path.ts";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Create a Narrowleaf account" }];
}

export function loader({ request, context }: Route.LoaderArgs) {
  const returnPath = new URL(request.url).searchParams.get("return");
  if (context.get(ownerIdContext) !== null) {
    throw redirect(safeReturnPath(returnPath, request.url));
  }
  return { returnPath };
}

function signInHrefFor(returnPath: string | null): string {
  return returnPath === null
    ? "/sign-in"
    : `/sign-in?return=${encodeURIComponent(returnPath)}`;
}

export default function CreateAccount({ loaderData }: Route.ComponentProps) {
  const { returnPath } = loaderData;
  const signInHref = signInHrefFor(returnPath);
  return (
    <AuthenticationPage
      panelClassName="sm:border-border"
      footer={
        <>
          <p className="hidden max-w-104 text-center text-sm leading-normal text-muted-foreground sm:block">
            {passkeyAddressFootnote}
          </p>
          <p className="border-t border-border pt-3 text-center text-sm text-muted-foreground sm:hidden">
            Already have an account?{" "}
            <a
              href={signInHref}
              className="inline-flex min-h-11 items-center px-2 font-semibold"
            >
              Sign in
            </a>
          </p>
        </>
      }
    >
      <CreateAccountForm returnPath={returnPath} signInHref={signInHref} />
    </AuthenticationPage>
  );
}
