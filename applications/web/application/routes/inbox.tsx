import { decodeCursor } from "@narrowleaf/domain/cursor";
import {
  data,
  redirect,
  useFetcher,
  useLoaderData,
  useNavigation,
  useRouteLoaderData,
} from "react-router";
import type { Route } from "./+types/inbox";
import type { loader as signedInLoader } from "./signed-in.tsx";
import { CaptureForm } from "../components/capture-form.tsx";
import { ConnectionBanners } from "../components/connection-banners.tsx";
import { InboxEmptyState } from "../components/inbox-empty-state.tsx";
import { InboxPagesNavigation } from "../components/inbox-pages-navigation.tsx";
import { InboxTaskList } from "../components/inbox-task-list.tsx";
import { ListFilterNavigation } from "../components/list-filter-navigation.tsx";
import { pendingCapture } from "../library/capture/pending-capture.ts";
import { captureTask } from "../library/capture-task.ts";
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
  return [{ title: "Inbox · Narrowleaf" }];
}

export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "capture") {
    return captureTask({ context, request, form });
  }
  if (intent === "complete") {
    return completeFromForm({
      context,
      request,
      form,
      method: "completeTask",
    });
  }
  return data({ error: "invalid" }, { status: 422 });
}

/**
 * Without this, a fetcher whose action throws, or whose request fails, sends its error to the
 * route's error boundary and replaces the Inbox
 * (documentation/steel-thread-contract.md, "Error responses").
 */
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
  try {
    return await serverAction();
  } catch {
    return data({ error: "unavailable" }, { status: 503 });
  }
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { ownerId, user } = requireOwner(context, request);
  const cursor = new URL(request.url).searchParams.get("cursor");
  const page = await callDurableObject(
    () => user.listInbox({ cursor, limit: pageSize }),
    { requestId: context.get(requestIdContext) },
  );
  const onLaterPage = decodeCursor(cursor) !== null;
  // Everything older was completed meanwhile: don't strand anyone on an empty page.
  if (onLaterPage && page.items.length === 0) throw redirect("/inbox");
  // A fresh id on every load, so a form without JavaScript always carries one nobody has used.
  return { ...page, onLaterPage, ownerId, captureId: crypto.randomUUID() };
}

export default function Inbox() {
  const { items, nextCursor, total, onLaterPage, ownerId, captureId } =
    useLoaderData<typeof loader>();
  const shared = useRouteLoaderData<typeof signedInLoader>("routes/signed-in");
  const navigation = useNavigation();
  const busy = useDelayedFlag(navigation.state === "loading", 300);
  // The capture form's fetcher, shared by its key, so the list can read what is in flight.
  const fetcher = useFetcher({ key: "capture" });
  const { offline, sessionEnded } = useConnectionState();
  const blocked = offline || sessionEnded;
  useFocusAfterCompletion({
    visibleIds: items.map((task) => task.id),
    onLaterPage,
  });
  if (shared === undefined)
    throw new Error("The signed-in layout didn't load.");
  const capture = pendingCapture({
    state: fetcher.state,
    formData: fetcher.formData,
    itemIds: items.map((task) => task.id),
    onLaterPage,
  });

  return (
    <div className="mx-auto flex max-w-170 flex-col gap-5 px-4 pt-5 pb-6 md:gap-6 md:px-6 md:pt-10 md:pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl leading-tight font-semibold md:text-3xl">
          Inbox
        </h1>
        <ListFilterNavigation current="todo" />
      </div>
      <ConnectionBanners />
      <CaptureForm
        captureId={captureId}
        onLaterPage={onLaterPage}
        ownerId={ownerId}
      />
      <StatusRegion />
      {total === 0 && capture === null ? (
        <InboxEmptyState />
      ) : (
        <>
          <InboxTaskList
            tasks={items}
            now={shared.now}
            timeZone={shared.timeZone}
            busy={busy}
            capture={capture}
            checkboxesDisabled={fetcher.state !== "idle" || blocked}
          />
          {total > 0 && (
            <>
              <InboxPagesNavigation
                total={total}
                nextCursor={nextCursor}
                onLaterPage={onLaterPage}
              />
              <p className="text-sm text-muted-foreground">
                <span className="md:hidden">
                  {"Tap a task's box to mark it done."}
                </span>
                <span className="hidden md:inline">
                  Check a task to mark it done.
                </span>
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
