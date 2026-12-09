import { Button } from "@narrowleaf/components/button";
import { formatPasskeyDate } from "@narrowleaf/domain/format-passkey-date";
import KeyRound from "lucide-react/icons/key-round";
import { useEffect, useRef, type MouseEvent } from "react";
import { Form } from "react-router";
import { AddPasskey } from "./add-passkey.tsx";
import type { SettledSubmission } from "./use-settled-submission.ts";

export type ListedPasskey = {
  credentialId: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
};

type PasskeysSectionProperties = {
  passkeys: ListedPasskey[];
  now: number;
  timeZone: string;
  hydrated: boolean;
  submittingIntent: string | null;
  settled: SettledSubmission | null;
  /** A removal never reached the server, or failed there: every row stays, so Remove is the retry. */
  removeFailed: boolean;
  onAdded: () => void;
};

type PasskeyRowProperties = {
  passkey: ListedPasskey;
  now: number;
  timeZone: string;
  onlyOne: boolean;
  busy: boolean;
};

function PasskeyRow({
  passkey,
  now,
  timeZone,
  onlyOne,
  busy,
}: PasskeyRowProperties) {
  const added = formatPasskeyDate(passkey.createdAt, now, timeZone);
  // The board draws `Added just now · Not used yet`: the whole second part is replaced.
  const used =
    passkey.lastUsedAt === null
      ? "Not used yet"
      : `Last used ${formatPasskeyDate(passkey.lastUsedAt, now, timeZone)}`;
  const ignoreClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy) event.preventDefault();
  };
  return (
    <li className="flex items-center gap-3 border-t border-border py-3 first:border-t-0 md:gap-3.5">
      <span className="flex size-9 flex-none items-center justify-center rounded-full bg-secondary">
        <KeyRound aria-hidden="true" className="size-[18px] text-primary" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span dir="auto" className="leading-snug break-words">
          {passkey.name}
        </span>
        <span className="text-sm text-muted-foreground">
          {`Added ${added} · ${used}`}
        </span>
      </div>
      <Form method="post" action="/profile" className="flex-none">
        <input type="hidden" name="intent" value="remove-passkey" />
        <input type="hidden" name="credentialId" value={passkey.credentialId} />
        <Button
          type="submit"
          variant="outline"
          disabled={onlyOne}
          aria-disabled={busy ? true : undefined}
          aria-label={`Remove passkey ${passkey.name}`}
          onClick={ignoreClick}
          className="min-h-11 min-w-11 flex-none text-destructive md:min-h-11"
        >
          Remove
        </Button>
      </Form>
    </li>
  );
}

/** Where focus goes once a removal has finished and its row is gone. */
function useFocusAfterRemoval(settled: SettledSubmission | null) {
  const addButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (settled?.intent !== "remove-passkey") return;
    if (
      settled.status !== "passkey-removed" &&
      settled.status !== "passkey-kept"
    ) {
      return;
    }
    const button = addButton.current;
    const usable =
      button !== null &&
      !button.disabled &&
      button.getAttribute("aria-disabled") !== "true";
    (usable ? button : heading.current)?.focus();
  }, [settled]);
  return { addButton, heading };
}

/** The list, its one-passkey note, and Add a passkey. Removing needs no confirmation. */
export function PasskeysSection({
  passkeys,
  now,
  timeZone,
  hydrated,
  submittingIntent,
  settled,
  removeFailed,
  onAdded,
}: PasskeysSectionProperties) {
  const { addButton, heading } = useFocusAfterRemoval(settled);
  const onlyOne = passkeys.length === 1;
  return (
    <section
      aria-labelledby="passkeys-heading"
      className="flex flex-col gap-4 border-t border-border pt-5 md:pt-6"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="passkeys-heading"
          ref={heading}
          tabIndex={-1}
          className="text-lg leading-snug font-semibold"
        >
          Passkeys
        </h2>
        <p className="text-sm leading-normal text-muted-foreground">
          {
            "You sign in with your device's fingerprint, face or screen lock. Add a second passkey so losing one device doesn't lock you out."
          }
        </p>
      </div>
      {passkeys.length === 0 ? null : (
        <ul aria-label="Your passkeys">
          {passkeys.map((passkey) => (
            <PasskeyRow
              key={passkey.credentialId}
              passkey={passkey}
              now={now}
              timeZone={timeZone}
              onlyOne={onlyOne}
              busy={submittingIntent !== null}
            />
          ))}
        </ul>
      )}
      {removeFailed ? (
        <p role="alert" className="text-sm text-destructive">
          Couldn't remove that passkey. Try again.
        </p>
      ) : null}
      {onlyOne ? (
        <p className="text-sm text-muted-foreground">
          {
            "This is your only passkey, so it can't be removed. Add another first."
          }
        </p>
      ) : null}
      <AddPasskey hydrated={hydrated} buttonRef={addButton} onAdded={onAdded} />
    </section>
  );
}
