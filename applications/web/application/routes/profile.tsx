import { isUuid } from "@narrowleaf/domain/is-uuid";
import Check from "lucide-react/icons/check";
import { useEffect, useState } from "react";
import {
  data,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useRouteLoaderData,
} from "react-router";
import type { Route } from "./+types/profile";
import type { loader as signedInLoader } from "./signed-in.tsx";
import { ConnectedApplicationsSection } from "../components/connected-applications-section.tsx";
import { PasskeysSection } from "../components/passkeys-section.tsx";
import { ProfileNameForm } from "../components/profile-name-form.tsx";
import { useSettledSubmission } from "../components/use-settled-submission.ts";
import { directoryStub } from "../library/authentication/sign-in.ts";
import {
  cloudflareContext,
  oauthContext,
  requestIdContext,
} from "../library/context.ts";
import { displayNameErrorMessage } from "../library/display-name-errors.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { disconnectGrant } from "../library/mcp/disconnect.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { validationFailed } from "../library/responses.ts";

type Context = Route.ActionArgs["context"];
type Owner = ReturnType<typeof requireOwner>;

const unnamedPasskey = "Passkey";

type ProfileStatus = { code: string; text: string; success: boolean };

/** The status line for a redirect's `status` code. An unknown code shows nothing. */
function statusFor(
  code: string | null,
  removed: string | null,
): ProfileStatus | null {
  switch (code) {
    case "name-saved": {
      return { code, text: "Name saved.", success: true };
    }
    case "passkey-removed": {
      const name = removed ?? unnamedPasskey;
      return { code, text: `Removed passkey “${name}”.`, success: true };
    }
    case "passkey-kept": {
      return {
        code,
        text: "That's your only passkey, so it stays.",
        success: false,
      };
    }
    case "application-disconnected": {
      return { code, text: "Disconnected", success: true };
    }
    default: {
      return null;
    }
  }
}

export function meta() {
  return [{ title: "Profile · Narrowleaf" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { user } = requireOwner(context, request);
  const options = { requestId: context.get(requestIdContext) };
  const [passkeys, connectedApplications] = await Promise.all([
    callDurableObject(() => user.listPasskeys(), options),
    callDurableObject(() => user.listMcpGrants(), options),
  ]);
  const parameters = new URL(request.url).searchParams;
  const status = statusFor(parameters.get("status"), parameters.get("removed"));
  return { passkeys, connectedApplications, status };
}

/**
 * Disconnects the approval whose opaque id was posted, in this person's own store only. An id that
 * isn't theirs is a 404 and changes nothing.
 */
async function disconnectApplication(
  owner: Owner,
  form: FormData,
  context: Context,
) {
  const grantId = form.get("grantId");
  if (typeof grantId !== "string" || !isUuid(grantId)) {
    return data({ error: "invalid" }, { status: 422 });
  }
  const outcome = await disconnectGrant({
    user: owner.user,
    ownerId: owner.ownerId,
    grantId,
    oauth: context.get(oauthContext),
    requestId: context.get(requestIdContext),
  });
  if (outcome === "unknown")
    return data({ error: "not-found" }, { status: 404 });
  return redirect("/profile?status=application-disconnected", 303);
}

async function rename(owner: Owner, form: FormData, context: Context) {
  const submitted = form.get("displayName");
  const displayName = typeof submitted === "string" ? submitted : "";
  const result = await callDurableObject(
    async () => await owner.user.renameProfile(displayName),
    { requestId: context.get(requestIdContext) },
  );
  if ("error" in result) {
    return validationFailed(
      { displayName: displayNameErrorMessage(result.error) },
      { displayName },
    );
  }
  return redirect("/profile?status=name-saved", 303);
}

/**
 * The person's own store decides first. A 404 (a retry, or an id that isn't theirs) still unlinks,
 * which does nothing for an identity that belongs to someone else.
 */
async function removePasskey(owner: Owner, form: FormData, context: Context) {
  const credentialId = form.get("credentialId");
  if (typeof credentialId !== "string" || credentialId === "") {
    return data({ error: "invalid" }, { status: 422 });
  }
  const options = { requestId: context.get(requestIdContext) };
  const { ownerId, user } = owner;
  const listed = await callDurableObject(() => user.listPasskeys(), options);
  const name = listed.find(
    (passkey) => passkey.credentialId === credentialId,
  )?.name;
  const result = await callDurableObject(
    async () => await user.removePasskey(credentialId),
    options,
  );
  if ("status" in result && result.status === 409) {
    return redirect("/profile?status=passkey-kept", 303);
  }
  const directory = directoryStub(context.get(cloudflareContext).environment);
  await callDurableObject(
    () => directory.unlinkIdentity("passkey", credentialId, ownerId),
    options,
  );
  const query = new URLSearchParams({ status: "passkey-removed" });
  if (name !== undefined) query.set("removed", name);
  return redirect(`/profile?${query.toString()}`, 303);
}

export async function action({ request, context }: Route.ActionArgs) {
  const owner = requireOwner(context, request);
  const form = await request.formData();
  switch (form.get("intent")) {
    case "rename": {
      return await rename(owner, form, context);
    }
    case "remove-passkey": {
      return await removePasskey(owner, form, context);
    }
    case "disconnect-application": {
      return await disconnectApplication(owner, form, context);
    }
    default: {
      return data({ error: "invalid" }, { status: 422 });
    }
  }
}

function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);
  return hydrated;
}

/** The refused name's message and what was typed, from the action's 422. */
function nameFailureOf(
  actionData: ReturnType<typeof useActionData<typeof action>>,
): { error: string; submitted: string } | null {
  if (actionData === undefined || !("fieldErrors" in actionData)) return null;
  const { fieldErrors, values } = actionData;
  const error = fieldErrors.displayName;
  return error === undefined
    ? null
    : { error, submitted: values.displayName ?? "" };
}

/** The intent of the form that failed, read from a copy so the server action still gets the body. */
async function submittedIntent(request: Request): Promise<string | null> {
  try {
    return intentOf(await request.clone().formData());
  } catch {
    return null;
  }
}

/** The intent of the submission the browser could not complete, from `clientAction`'s 503. */
function unavailableIntentOf(
  actionData: ReturnType<typeof useActionData<typeof clientAction>>,
): string | null {
  if (actionData === undefined || !("intent" in actionData)) return null;
  return actionData.intent;
}

/** The disconnect didn't happen: the store was unreachable, or the id was not one of this person's. */
function disconnectFailedOf(
  actionData: ReturnType<typeof useActionData<typeof clientAction>>,
  unavailableIntent: string | null,
): boolean {
  if (unavailableIntent === "disconnect-application") return true;
  return (
    actionData !== undefined &&
    "error" in actionData &&
    actionData.error === "not-found"
  );
}

function intentOf(formData: FormData | undefined): string | null {
  const intent = formData?.get("intent");
  return typeof intent === "string" ? intent : null;
}

/** "Passkey added." is client state: any later navigation clears it. */
function useAddedStatus() {
  const [added, setAdded] = useState(false);
  const navigating = useNavigation().state !== "idle";
  useEffect(() => {
    if (navigating) setAdded(false);
  }, [navigating]);
  return [added, setAdded] as const;
}

function StatusLine({ status }: { status: ProfileStatus | null }) {
  return (
    <p role="status" className="flex min-h-5 items-center gap-2 text-sm">
      {status === null ? null : (
        <>
          {status.success ? (
            <Check aria-hidden="true" className="size-4 text-success" />
          ) : null}
          {status.text}
        </>
      )}
    </p>
  );
}

const addedStatus: ProfileStatus = {
  code: "passkey-added",
  text: "Passkey added.",
  success: true,
};

/**
 * Without this, a rename or removal whose action throws (a 503 from `callDurableObject`), or whose
 * request fails, sends its error to the root boundary, which replaces Profile and drops what was
 * typed. Like the Inbox's, it turns the failure into data the page can show
 * (documentation/steel-thread-contract.md, "Error responses"). Without JavaScript a document
 * request still reaches the root boundary.
 */
export async function clientAction({
  request,
  serverAction,
}: Route.ClientActionArgs) {
  const intent = await submittedIntent(request);
  try {
    return await serverAction();
  } catch (error) {
    // `serverAction()` throws the action's redirect as a Response: that is the success path.
    if (error instanceof Response) throw error;
    return data({ error: "unavailable", intent }, { status: 503 });
  }
}

export default function Profile() {
  const { passkeys, connectedApplications, status } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof clientAction>();
  const shared = useRouteLoaderData<typeof signedInLoader>("routes/signed-in");
  const navigation = useNavigation();
  const hydrated = useHydrated();
  const [added, setAdded] = useAddedStatus();
  const nameFailure = nameFailureOf(actionData);
  // A 4xx action doesn't rerun the loader, so the last redirect's status would linger under the new answer.
  const shownStatus = actionData === undefined ? status : null;
  const unavailableIntent = unavailableIntentOf(actionData);
  const disconnectFailed = disconnectFailedOf(actionData, unavailableIntent);
  const settled = useSettledSubmission({
    status: status?.code ?? null,
    nameError: nameFailure !== null || unavailableIntent === "rename",
  });
  if (shared === undefined)
    throw new Error("The signed-in layout didn't load.");
  const submittingIntent = intentOf(navigation.formData);

  return (
    <div className="mx-auto flex max-w-170 flex-col gap-5 px-4 pt-5 pb-8 md:gap-6 md:px-6 md:pt-10 md:pb-16">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl leading-tight font-semibold md:text-3xl">
          Profile
        </h1>
        <p className="text-sm text-muted-foreground">
          Your name, and the passkeys you sign in with.
        </p>
      </div>
      <StatusLine status={added ? addedStatus : shownStatus} />
      <ProfileNameForm
        displayName={shared.displayName}
        error={nameFailure?.error}
        submittedName={nameFailure?.submitted}
        unavailable={unavailableIntent === "rename"}
        hydrated={hydrated}
        submittingIntent={submittingIntent}
        settled={settled}
      />
      <PasskeysSection
        passkeys={passkeys}
        now={shared.now}
        timeZone={shared.timeZone}
        hydrated={hydrated}
        submittingIntent={submittingIntent}
        settled={settled}
        removeFailed={unavailableIntent === "remove-passkey"}
        onAdded={() => {
          setAdded(true);
        }}
      />
      <ConnectedApplicationsSection
        grants={connectedApplications}
        timeZone={shared.timeZone}
        hydrated={hydrated}
        submittingIntent={submittingIntent}
        settled={settled}
        failed={disconnectFailed}
      />
    </div>
  );
}
