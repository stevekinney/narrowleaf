import { decodeCursor } from "@narrowleaf/domain/cursor";
import { groupByDay } from "@narrowleaf/domain/group-by-day";
import {
  redirect,
  useLoaderData,
  useNavigation,
  useRouteLoaderData,
} from "react-router";
import type { Route } from "./+types/done";
import type { loader as signedInLoader } from "./signed-in.tsx";
import { CompletedTaskList } from "../components/completed-task-list.tsx";
import { DoneEmptyState } from "../components/done-empty-state.tsx";
import { DonePagesNavigation } from "../components/done-pages-navigation.tsx";
import { ListFilterNavigation } from "../components/list-filter-navigation.tsx";
import { requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { requireOwner } from "../library/middleware/session.ts";
import { useDelayedFlag } from "../library/use-delayed-flag.ts";

const pageSize = 20;

export function meta() {
  return [{ title: "Done · Inbox · Narrowleaf" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { ownerStore } = requireOwner(context, request);
  const cursor = new URL(request.url).searchParams.get("cursor");
  const page = await callDurableObject(
    () => ownerStore.listDone({ cursor, limit: pageSize }),
    { requestId: context.get(requestIdContext) },
  );
  const onLaterPage = decodeCursor(cursor) !== null;
  // Everything older is gone: don't strand anyone on an empty page.
  if (onLaterPage && page.items.length === 0) throw redirect("/inbox/done");
  return { ...page, onLaterPage };
}

export default function Done() {
  const { items, nextCursor, total, onLaterPage } =
    useLoaderData<typeof loader>();
  const shared = useRouteLoaderData<typeof signedInLoader>("routes/signed-in");
  const busy = useDelayedFlag(useNavigation().state === "loading", 300);
  if (shared === undefined)
    throw new Error("The signed-in layout didn't load.");

  return (
    <div className="mx-auto flex max-w-170 flex-col gap-5 px-4 pt-5 pb-6 md:gap-6 md:px-6 md:pt-10 md:pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl leading-tight font-semibold md:text-3xl">
          Inbox
        </h1>
        <ListFilterNavigation current="done" />
      </div>
      {total === 0 ? (
        <DoneEmptyState />
      ) : (
        <>
          <CompletedTaskList
            groups={groupByDay(items, shared.now, shared.timeZone)}
            busy={busy}
          />
          <DonePagesNavigation
            total={total}
            nextCursor={nextCursor}
            onLaterPage={onLaterPage}
          />
          <p className="text-sm text-muted-foreground">
            Completed tasks stay here.
          </p>
        </>
      )}
    </div>
  );
}
