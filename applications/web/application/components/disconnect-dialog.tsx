import {
  AlertDialog,
  AlertDialogActions,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@narrowleaf/components/alert-dialog";
import { Button } from "@narrowleaf/components/button";
import { formatApprovalTime } from "@narrowleaf/domain/format-approval-time";
import type { RefObject } from "react";
import { Form } from "react-router";
import type { ConnectedApplication } from "./connected-application-row.tsx";

type DisconnectDialogProperties = {
  grant: ConnectedApplication | null;
  timeZone: string;
  /** The disconnect is being saved: the dialog stays open and nothing in it can be pressed again. */
  busy: boolean;
  cancelRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
};

/**
 * The confirmation for one approval. It names the approval, and its description carries the approval
 * time so two approvals with the same name can be told apart. Opening focuses Cancel.
 */
export function DisconnectDialog({
  grant,
  timeZone,
  busy,
  cancelRef,
  onClose,
}: DisconnectDialogProperties) {
  return (
    <AlertDialog
      open={grant !== null}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AlertDialogContent initialFocus={cancelRef} finalFocus={false}>
        {grant === null ? null : (
          <>
            <AlertDialogTitle>
              Disconnect <span dir="auto">{grant.clientName}</span>?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {`Approved ${formatApprovalTime(grant.createdAt, timeZone)}.`}
            </AlertDialogDescription>
            <Form method="post" action="/profile">
              <input
                type="hidden"
                name="intent"
                value="disconnect-application"
              />
              <input type="hidden" name="grantId" value={grant.id} />
              <AlertDialogActions>
                <AlertDialogClose
                  render={
                    <Button
                      ref={cancelRef}
                      type="button"
                      variant="outline"
                      disabled={busy}
                    />
                  }
                >
                  Cancel
                </AlertDialogClose>
                <Button type="submit" variant="destructive" disabled={busy}>
                  {busy ? "Disconnecting…" : "Disconnect"}
                </Button>
              </AlertDialogActions>
            </Form>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
