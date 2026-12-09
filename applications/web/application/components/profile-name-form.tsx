import { Button } from "@narrowleaf/components/button";
import { Input } from "@narrowleaf/components/input";
import { Label } from "@narrowleaf/components/label";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Form } from "react-router";
import type { SettledSubmission } from "./use-settled-submission.ts";

type ProfileNameFormProperties = {
  displayName: string;
  /** The server's message for the name that was just submitted, when it was refused. */
  error: string | undefined;
  /** What was typed when the server refused it, so a form without JavaScript keeps it. */
  submittedName: string | undefined;
  /** The save never reached the server, or failed there: the typed name stays and Save offers another go. */
  unavailable: boolean;
  hydrated: boolean;
  /** The intent of the form that is being submitted right now, if any. */
  submittingIntent: string | null;
  settled: SettledSubmission | null;
};

const failedNameMessage =
  "Couldn't save your name. What you typed is still here, so try again.";

/** The server's refusal wins; otherwise a failed save has its own sentence. */
function nameMessage(
  error: string | undefined,
  unavailable: boolean,
): string | undefined {
  return error ?? (unavailable ? failedNameMessage : undefined);
}

/** A refusal is plain text next to the input; a failed save is announced. */
function NameMessage({
  message,
  refused,
}: {
  message: string | undefined;
  refused: boolean;
}) {
  if (message === undefined) return null;
  return (
    <p
      id="name-error"
      role={refused ? undefined : "alert"}
      className="text-sm text-destructive"
    >
      {message}
    </p>
  );
}

function saveLabel(saving: boolean, unavailable: boolean): string {
  if (saving) return "Saving…";
  return unavailable ? "Try again" : "Save";
}

/** The typed name, which a new saved name replaces (the saved one is the normalized form). */
function useTypedName(displayName: string, submittedName: string | undefined) {
  const [value, setValue] = useState(submittedName ?? displayName);
  const [seenName, setSeenName] = useState(displayName);
  if (seenName !== displayName) {
    setSeenName(displayName);
    setValue(displayName);
  }
  return [value, setValue] as const;
}

/** Edits the saved display name; the layout revalidates, so the header follows. */
export function ProfileNameForm({
  displayName,
  error,
  submittedName,
  unavailable,
  hydrated,
  submittingIntent,
  settled,
}: ProfileNameFormProperties) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useTypedName(displayName, submittedName);

  useEffect(() => {
    if (settled?.intent !== "rename") return;
    if (settled.status === "name-saved" || settled.nameError) {
      inputRef.current?.focus();
    }
  }, [settled]);

  const saving = submittingIntent !== null;
  const message = nameMessage(error, unavailable);
  const ignoreClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (submittingIntent !== null) event.preventDefault();
  };
  return (
    <section
      aria-labelledby="name-heading"
      className="flex flex-col gap-4 pt-5 md:pt-6"
    >
      <h2 id="name-heading" className="text-lg leading-snug font-semibold">
        Name
      </h2>
      <Form
        method="post"
        action="/profile"
        noValidate
        className="flex flex-col gap-2"
      >
        <input type="hidden" name="intent" value="rename" />
        <Label htmlFor="display-name" className="sr-only">
          Display name
        </Label>
        <div className="flex flex-wrap gap-2">
          <Input
            ref={inputRef}
            id="display-name"
            name="displayName"
            type="text"
            autoComplete="nickname"
            dir="auto"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
            }}
            autoFocus={error !== undefined && !hydrated}
            aria-invalid={error === undefined ? undefined : true}
            aria-describedby={
              message === undefined ? "name-help" : "name-error name-help"
            }
            className="min-w-0 flex-[1_1_15rem]"
          />
          <Button
            type="submit"
            disabled={hydrated && value.trim() === displayName}
            aria-disabled={submittingIntent === null ? undefined : true}
            onClick={ignoreClick}
            className="min-h-11 flex-none md:min-h-11"
          >
            {saveLabel(saving, unavailable)}
          </Button>
        </div>
        <NameMessage message={message} refused={error !== undefined} />
        <p id="name-help" className="text-sm text-muted-foreground">
          Shown in the header. Nobody else sees it.
        </p>
      </Form>
    </section>
  );
}
