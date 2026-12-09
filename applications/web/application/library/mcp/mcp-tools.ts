import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import type { User } from "@narrowleaf/storage/user";
import { z } from "zod";
import { callDurableObject } from "../durable-object-call.ts";
import {
  taskForClient,
  toolFailure,
  toolSuccess,
  type ToolFailure,
} from "./mcp-results.ts";

/** Everything a tool call needs, all of it fixed by the verified grant before dispatch. */
export type ToolAccess = {
  user: DurableObjectStub<User>;
  applicationGrantId: string;
  requestId: string;
};

const statusLabels: Record<number, ToolFailure> = {
  401: { error: "invalid_token", status: 401 },
  403: { error: "insufficient_scope", status: 403 },
};

function statusOfThrown(thrown: unknown): number {
  if (thrown instanceof Response) return thrown.status;
  if (typeof thrown !== "object" || thrown === null) return 500;
  const init: unknown = Reflect.get(thrown, "init");
  const status: unknown =
    typeof init === "object" && init !== null
      ? Reflect.get(init, "status")
      : undefined;
  return typeof status === "number" ? status : 500;
}

/** A Durable Object call, with a timeout or overload as `unavailable` and anything else as `unexpected`. */
async function guarded<Result>(
  access: ToolAccess,
  operation: () => Promise<Result>,
): Promise<{ result: Result } | { failure: CallToolResult }> {
  try {
    const result = await callDurableObject(operation, {
      requestId: access.requestId,
    });
    return { result };
  } catch (thrown) {
    const unavailable = statusOfThrown(thrown) === 503;
    const failure: ToolFailure = unavailable
      ? { error: "unavailable", status: 503 }
      : { error: "unexpected", status: 500 };
    return { failure: toolFailure(failure, access.requestId) };
  }
}

function refusal(
  result: { status: number },
  access: ToolAccess,
): CallToolResult | null {
  const known = statusLabels[result.status];
  return known === undefined ? null : toolFailure(known, access.requestId);
}

/** The grant check and the read happen in the one Durable Object call. */
export async function listInbox(
  access: ToolAccess,
  input: { cursor?: string | null | undefined; limit?: number | undefined },
): Promise<CallToolResult> {
  const outcome = await guarded(access, async () =>
    access.user.listInboxForGrant(access.applicationGrantId, {
      cursor: input.cursor ?? null,
      limit: input.limit ?? Number.NaN,
    }),
  );
  if ("failure" in outcome) return outcome.failure;
  const { result } = outcome;
  if ("items" in result) {
    return toolSuccess({
      items: result.items.map((task) => taskForClient(task)),
      nextCursor: result.nextCursor,
      total: result.total,
    });
  }
  return (
    refusal(result, access) ?? toolFailure(unexpectedFailure, access.requestId)
  );
}

const unexpectedFailure: ToolFailure = { error: "unexpected", status: 500 };

/** The grant check and the write happen in the one Durable Object call; a refusal writes nothing. */
export async function captureToInbox(
  access: ToolAccess,
  input: { id: string; title: string },
): Promise<CallToolResult> {
  const outcome = await guarded(access, async () =>
    access.user.captureForGrant(
      access.applicationGrantId,
      input.id,
      input.title,
    ),
  );
  if ("failure" in outcome) return outcome.failure;
  const { result } = outcome;
  if ("task" in result) {
    return toolSuccess({ task: taskForClient(result.task) });
  }
  if ("fieldErrors" in result) {
    return toolFailure(
      {
        error: "validation_failed",
        status: 422,
        fieldErrors: { ...result.fieldErrors },
      },
      access.requestId,
    );
  }
  if (result.status === 429) {
    return toolFailure(
      {
        error: "rate_limited",
        status: 429,
        retryAfterSeconds: result.retryAfterSeconds,
      },
      access.requestId,
    );
  }
  return (
    refusal(result, access) ?? toolFailure(unexpectedFailure, access.requestId)
  );
}

const listInboxInput = z.object({
  cursor: z.string().nullish(),
  limit: z.number().optional(),
});
const captureInput = z.object({ id: z.string(), title: z.string() });

/** The whole tool catalog: reading the Inbox and adding to it, nothing that edits, completes or deletes. */
export function createInboxServer(access: ToolAccess): McpServer {
  const server = new McpServer({ name: "narrowleaf", version: "1.0.0" });
  server.registerTool(
    "list_inbox",
    {
      title: "List your Inbox",
      description:
        "Lists the open items in your Inbox, newest first. Pass the returned nextCursor for the next page.",
      inputSchema: listInboxInput,
      annotations: { readOnlyHint: true },
    },
    async (input) => await listInbox(access, input),
  );
  server.registerTool(
    "capture_to_inbox",
    {
      title: "Add to your Inbox",
      description:
        "Adds one item to your Inbox. Send a new UUID as id; sending the same id again returns the original item.",
      inputSchema: captureInput,
    },
    async (input) => await captureToInbox(access, input),
  );
  return server;
}
