import { Button } from "@narrowleaf/components/button";
import { Input } from "@narrowleaf/components/input";
import { Label } from "@narrowleaf/components/label";
import { useEffect, useRef, useState } from "react";
import { displayNameErrorMessage } from "../library/display-name-errors.ts";

type DevelopmentSignInFormProperties = {
  error: "empty" | "too-long" | null;
  name: string;
  returnPath: string | null;
};

const errorId = "development-name-error";

function finishAction(returnPath: string | null): string {
  const base = "/auth/development/finish";
  return returnPath === null
    ? base
    : `${base}?return=${encodeURIComponent(returnPath)}`;
}

/** A plain form, so it works without JavaScript; the effect only adds the time zone, focus and the hydration flag. */
export function DevelopmentSignInForm({
  error,
  name: initialName,
  returnPath,
}: DevelopmentSignInFormProperties) {
  const [name, setName] = useState(initialName);
  const [timeZone, setTimeZone] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (error !== null) field.current?.focus();
    setHydrated(true);
  }, [error]);

  const trimmed = name.trim();
  return (
    <form
      method="post"
      action={finishAction(returnPath)}
      className="flex flex-col gap-6"
      data-hydrated={hydrated ? "true" : "false"}
    >
      <div className="flex flex-col gap-2">
        <Label
          htmlFor="development-name"
          className="text-[0.875rem] font-semibold sm:text-sm"
        >
          Name
        </Label>
        <Input
          ref={field}
          id="development-name"
          name="name"
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          dir="auto"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          aria-invalid={error === null ? undefined : true}
          aria-describedby={error === null ? undefined : errorId}
          className="min-h-12 bg-background px-4 font-mono text-base sm:min-h-11 sm:text-[0.875rem]"
        />
        {error === null ? null : (
          <p id={errorId} className="text-sm text-destructive">
            {displayNameErrorMessage(error)}
          </p>
        )}
      </div>
      <input type="hidden" name="timeZone" value={timeZone} />
      <Button
        type="submit"
        className="min-h-12 w-full whitespace-normal bg-foreground text-base text-background [overflow-wrap:anywhere] hover:bg-foreground/90 sm:min-h-11 md:min-h-11"
      >
        {trimmed === "" ? "Sign in" : `Sign in as ${trimmed}`}
      </Button>
    </form>
  );
}
