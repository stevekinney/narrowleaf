import { decodeCursor } from "@narrowleaf/domain/cursor";
import {
  data,
  redirect,
  useLoaderData,
  useNavigation,
  useRouteLoaderData,
} from "react-router";
import type { Route } from "./+types/focus";
import type { loader as signedInLoader } from "./signed-in.tsx";
import { ConnectionBanners } from "../components/connection-banners.tsx";
import { FocusActionList } from "../components/focus-action-list.tsx";
import { FocusEmptyState } from "../components/focus-empty-state.tsx";
import { FocusPagesNavigation } from "../components/focus-pages-navigation.tsx";
import { completeFromForm } from "../library/complete-tasks.ts";
import { useConnectionState } from "../library/connection-state.ts";
import { requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { StatusRegion } from "../library/status-announcement.tsx";
import { useDelayedFlag } from "../library/use-delayed-flag.ts";
import { useFocusAfterCompletion } from "../library/use-focus-after-completion.ts";

const pageSize = 20;

export function meta() {
  return [{ title: "Focus · Narrowleaf" }];
}

export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  if (form.get("intent") === "complete") {
    return completeFromForm({
      context,
      request,
      form,
      method: "completeNextAction",
    });
  }
  return data({ error: "invalid" }, { status: 422 });
}

/** The Inbox's reason: a failed fetcher must not replace the page with the error boundary. */
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
  try {
    return await serverAction();
  } catch {
    return data({ error: "unavailable" }, { status: 503 });
  }
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { user } = requireOwner(context, request);
  const cursor = new URL(request.url).searchParams.get("cursor");
  const page = await callDurableObject(
    () => user.listFocus({ cursor, limit: pageSize }),
    { requestId: context.get(requestIdContext) },
  );
  const onLaterPage = decodeCursor(cursor) !== null;
  // Everything older was completed meanwhile: don't strand anyone on an empty page.
  if (onLaterPage && page.items.length === 0) throw redirect("/focus");
  return { ...page, onLaterPage };
}

export default function Focus() {
  const { items, nextCursor, total, onLaterPage } =
    useLoaderData<typeof loader>();
  const shared = useRouteLoaderData<typeof signedInLoader>("routes/signed-in");
  const busy = useDelayedFlag(useNavigation().state === "loading", 300);
  const { offline, sessionEnded } = useConnectionState();
  useFocusAfterCompletion({
    visibleIds: items.map((action) => action.id),
    onLaterPage,
    list: "focus",
  });
  if (shared === undefined)
    throw new Error("The signed-in layout didn't load.");

  return (
    <div className="mx-auto flex max-w-170 flex-col gap-5 px-4 pt-5 pb-6 md:gap-6 md:px-6 md:pt-10 md:pb-16">
      <h1
        id="focus-heading"
        tabIndex={-1}
        className="text-2xl leading-tight font-semibold md:text-3xl"
      >
        Focus
      </h1>
      <ConnectionBanners />
      <StatusRegion />
      {total === 0 ? (
        <FocusEmptyState />
      ) : (
        <>
          <FocusActionList
            actions={items}
            now={shared.now}
            timeZone={shared.timeZone}
            busy={busy}
            checkboxesDisabled={offline || sessionEnded}
          />
          <FocusPagesNavigation
            total={total}
            nextCursor={nextCursor}
            onLaterPage={onLaterPage}
          />
        </>
      )}
    </div>
  );
}
