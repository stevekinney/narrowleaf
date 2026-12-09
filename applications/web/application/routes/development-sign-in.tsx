import { cn } from "@narrowleaf/components/class-names";
import Code from "lucide-react/icons/code";
import type { Route } from "./+types/development-sign-in";
import { AuthenticationPage } from "../components/authentication-page.tsx";
import { DevelopmentSignInForm } from "../components/development-sign-in-form.tsx";
import {
  developmentDeployedNotice,
  developmentEyebrow,
  developmentHeading,
  developmentIntroduction,
} from "../library/development-sign-in-text.ts";
import { notFound } from "../library/responses.ts";

const defaultName = "dev-sam";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Sign in as · Narrowleaf" }];
}

type NameError = "empty" | "too-long" | null;

function errorFor(value: string | null): NameError {
  return value === "empty" || value === "too-long" ? value : null;
}

function nameFor(error: NameError, typed: string | null): string {
  if (error === "empty") return "";
  if (error === "too-long") return typed ?? "";
  return typed ?? defaultName;
}

export function loader({ request, context }: Route.LoaderArgs) {
  if (!import.meta.env.DEV) throw notFound(context);
  const parameters = new URL(request.url).searchParams;
  const error = errorFor(parameters.get("error"));
  return {
    error,
    name: nameFor(error, parameters.get("name")),
    returnPath: parameters.get("return"),
  };
}

function DevelopmentEyebrow({ className }: { className: string }) {
  return (
    <span
      className={cn(
        "bg-warning text-xs font-semibold tracking-[0.04em] text-warning-foreground",
        className,
      )}
    >
      <Code size={12} strokeWidth={2.4} aria-hidden="true" />
      {developmentEyebrow}
    </span>
  );
}

export default function DevelopmentSignIn({
  loaderData,
}: Route.ComponentProps) {
  const { error, name, returnPath } = loaderData;
  return (
    <AuthenticationPage
      banner={
        <DevelopmentEyebrow className="flex w-full items-center justify-center gap-1.5 px-4 py-2 sm:hidden" />
      }
      panelClassName="sm:border-2 sm:border-dashed sm:border-warning"
      footer={
        <p className="border-t pt-3 text-center text-[0.875rem] text-muted-foreground sm:hidden">
          {developmentDeployedNotice}{" "}
          <a href="/sign-in" className="inline-block py-3 font-semibold">
            Use a passkey
          </a>
        </p>
      }
    >
      <div className="flex flex-col gap-2 sm:items-start sm:gap-3">
        <DevelopmentEyebrow className="hidden items-center gap-1.5 self-start rounded-full px-3 py-1 sm:inline-flex" />
        <h1 className="font-serif text-3xl leading-[1.15] font-semibold sm:text-2xl sm:leading-[1.2]">
          {developmentHeading}
        </h1>
        <p className="text-base text-muted-foreground">
          {developmentIntroduction}
        </p>
      </div>
      <DevelopmentSignInForm
        error={error}
        name={name}
        returnPath={returnPath}
      />
      <div className="flex flex-col gap-2.5 text-sm leading-[1.6] text-muted-foreground sm:border-t sm:pt-5">
        <p>
          Without a session, <code>pnpm run dev</code> already signs you in as{" "}
          <code>NARROWLEAF_DEV_USER</code> from <code>.dev.vars</code>.
        </p>
        <p className="hidden sm:block">
          {developmentDeployedNotice}{" "}
          <a href="/sign-in" className="font-semibold">
            Use a passkey instead
          </a>
        </p>
      </div>
    </AuthenticationPage>
  );
}
