import { Button } from "@narrowleaf/components/button";
import { formatApprovalTime } from "@narrowleaf/domain/format-approval-time";
import { mcpScopeLabels, type McpScope } from "@narrowleaf/domain/mcp-scopes";
import type { MouseEvent } from "react";
import { Form } from "react-router";

export type ConnectedApplication = {
  id: string;
  clientName: string;
  scopes: McpScope[];
  createdAt: number;
};

type RowProperties = {
  grant: ConnectedApplication;
  timeZone: string;
  /** Another submission is in flight, so pressing Disconnect does nothing yet. */
  busy: boolean;
  /** With JavaScript the button opens the dialog; without it the form goes to the confirmation page. */
  hydrated: boolean;
  onDisconnect: (grant: ConnectedApplication, invoker: HTMLElement) => void;
};

/** One approval: the client's name, what it may do and when it was approved. */
export function ConnectedApplicationRow({
  grant,
  timeZone,
  busy,
  hydrated,
  onDisconnect,
}: RowProperties) {
  const approved = formatApprovalTime(grant.createdAt, timeZone);
  const press = (event: MouseEvent<HTMLButtonElement>) => {
    if (!hydrated) return;
    event.preventDefault();
    if (!busy) onDisconnect(grant, event.currentTarget);
  };
  return (
    <li className="flex items-center gap-3 border-t border-border py-3 first:border-t-0 md:gap-3.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span dir="auto" className="leading-snug break-words">
          {grant.clientName}
        </span>
        <span className="text-sm text-muted-foreground">
          {grant.scopes.map((scope) => mcpScopeLabels[scope]).join(" · ")}
        </span>
        <span className="text-sm text-muted-foreground">{`Approved ${approved}`}</span>
      </div>
      <Form
        method="get"
        action={`/profile/connected-applications/${grant.id}`}
        className="flex-none"
      >
        <Button
          type="submit"
          variant="outline"
          aria-disabled={busy ? true : undefined}
          aria-label={`Disconnect ${grant.clientName}, approved ${approved}`}
          onClick={press}
          data-slot="disconnect"
          className="min-h-11 min-w-11 flex-none text-destructive md:min-h-11"
        >
          Disconnect
        </Button>
      </Form>
    </li>
  );
}
