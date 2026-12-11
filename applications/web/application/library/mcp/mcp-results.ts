import type { CallToolResult } from "@modelcontextprotocol/server";
import type { Task } from "@narrowleaf/domain/task";

// The structured tool errors of documentation/decisions/0035-preserve-clarify-drafts-and-structure-mcp-errors.md.
export type ToolFailure =
  | { error: "invalid_token"; status: 401 }
  | { error: "insufficient_scope"; status: 403 }
  | {
      error: "validation_failed";
      status: 422;
      fieldErrors: Record<string, string>;
    }
  | { error: "rate_limited"; status: 429; retryAfterSeconds: number }
  | { error: "unavailable"; status: 503 }
  | { error: "unexpected"; status: 500 };

const messages = {
  invalid_token:
    "This connection was disconnected. Connect again in your client.",
  insufficient_scope: "This connection doesn't have permission to do that.",
  validation_failed: "The input isn't valid.",
  rate_limited: "Too many requests. Try again shortly.",
  unavailable: "Narrowleaf is temporarily unavailable. Try again.",
  unexpected: "Something went wrong. Try again.",
} satisfies Record<ToolFailure["error"], string>;

/** `isError`, one plain text item and `structuredContent` carrying `error`, `status` and `requestId`. */
export function toolFailure(
  failure: ToolFailure,
  requestId: string,
): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: messages[failure.error] }],
    structuredContent: { ...failure, requestId },
  };
}

export function toolSuccess(payload: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

/** What a client sees of a task: nothing that is internal to the store. */
export function taskForClient(task: Task) {
  return {
    id: task.id,
    title: task.title,
    createdAt: new Date(task.createdAt).toISOString(),
  };
}
