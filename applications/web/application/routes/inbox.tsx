import { decodeCursor } from "@narrowleaf/domain/cursor";
import {
  redirect,
  useLoaderData,
  useNavigation,
  useRouteLoaderData,
} from "react-router";
import type { Route } from "./+types/inbox";
import type { loader as signedInLoader } from "./signed-in.tsx";
import { InboxEmptyState } from "../components/inbox-empty-state.tsx";
import { InboxPagesNavigation } from "../components/inbox-pages-navigation.tsx";
import { InboxTaskList } from "../components/inbox-task-list.tsx";
import { ListFilterNavigation } from "../components/list-filter-navigation.tsx";
import { requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { useDelayedFlag } from "../library/use-delayed-flag.ts";

const pageSize = 20;

export function meta() {
  return [{ title: "Inbox · Narrowleaf" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { ownerStore } = requireOwner(context, request);
  const cursor = new URL(request.url).searchParams.get("cursor");
  const page = await callDurableObject(
    () => ownerStore.listInbox({ cursor, limit: pageSize }),
    { requestId: context.get(requestIdContext) },
  );
  const onLaterPage = decodeCursor(cursor) !== null;
  // Everything older was completed meanwhile: don't strand anyone on an empty page.
  if (onLaterPage && page.items.length === 0) throw redirect("/inbox");
  return { ...page, onLaterPage };
}

export default function Inbox() {
  const { items, nextCursor, total, onLaterPage } =
    useLoaderData<typeof loader>();
  const shared = useRouteLoaderData<typeof signedInLoader>("routes/signed-in");
  const navigation = useNavigation();
  const busy = useDelayedFlag(navigation.state === "loading", 300);
  if (shared === undefined)
    throw new Error("The signed-in layout didn't load.");

  return (
    <div className="mx-auto flex max-w-170 flex-col gap-5 px-4 pt-5 pb-6 md:gap-6 md:px-6 md:pt-10 md:pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl leading-tight font-semibold md:text-3xl">
          Inbox
        </h1>
        <ListFilterNavigation current="todo" />
      </div>
      {total === 0 ? (
        <InboxEmptyState />
      ) : (
        <>
          <InboxTaskList
            tasks={items}
            now={shared.now}
            timeZone={shared.timeZone}
            busy={busy}
          />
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
    </div>
  );
}
