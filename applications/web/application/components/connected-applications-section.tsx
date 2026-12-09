import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  ConnectedApplicationRow,
  type ConnectedApplication,
} from "./connected-application-row.tsx";
import { DisconnectDialog } from "./disconnect-dialog.tsx";
import type { SettledSubmission } from "./use-settled-submission.ts";

type SectionProperties = {
  grants: ConnectedApplication[];
  timeZone: string;
  hydrated: boolean;
  submittingIntent: string | null;
  settled: SettledSubmission | null;
  /** The last disconnect didn't happen: the row stays and its control is back. */
  failed: boolean;
};

const intent = "disconnect-application";
const disconnectedStatus = "application-disconnected";

type FocusPlan = "invoker" | "removal" | null;

/** The Disconnect that took the removed row's place, else the one before it, else the heading. */
function focusAfterRemoval(
  section: HTMLElement | null,
  heading: HTMLElement | null,
  index: number,
) {
  const buttons = section?.querySelectorAll<HTMLElement>(
    "[data-slot=disconnect]",
  );
  const count = buttons?.length ?? 0;
  const next =
    count === 0 ? undefined : buttons?.item(Math.min(index, count - 1));
  (next ?? heading)?.focus();
}

/**
 * Where focus goes once the dialog is closed: back to the control that opened it (Cancel, Escape, a
 * failure), or after a durable disconnect to the next Disconnect, then the previous one, then the
 * heading when the list is empty.
 */
function useDisconnectFocus(
  open: boolean,
  refs: {
    section: RefObject<HTMLElement | null>;
    heading: RefObject<HTMLElement | null>;
    removedIndex: RefObject<number>;
  },
) {
  const invoker = useRef<HTMLElement | null>(null);
  const plan = useRef<FocusPlan>(null);
  const { section, heading, removedIndex } = refs;

  useEffect(() => {
    if (open) return;
    const next = plan.current;
    plan.current = null;
    if (next === "invoker") invoker.current?.focus();
    if (next === "removal") {
      focusAfterRemoval(section.current, heading.current, removedIndex.current);
    }
  }, [open, section, heading, removedIndex]);

  const remember = useCallback((button: HTMLElement) => {
    invoker.current = button;
  }, []);
  const planFocus = useCallback((next: FocusPlan) => {
    plan.current = next;
  }, []);
  return { remember, planFocus };
}

function useDisconnectFlow({ grants, settled, failed }: SectionProperties) {
  const [chosen, setChosen] = useState<ConnectedApplication | null>(null);
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const removedIndex = useRef(0);
  const { remember, planFocus } = useDisconnectFocus(chosen !== null, {
    section,
    heading,
    removedIndex,
  });

  useEffect(() => {
    if (settled?.intent !== intent) return;
    const done = settled.status === disconnectedStatus && !failed;
    planFocus(done ? "removal" : "invoker");
    setChosen(null);
  }, [settled, failed, planFocus]);

  return {
    chosen,
    section,
    heading,
    cancel,
    open: (grant: ConnectedApplication, button: HTMLElement) => {
      removedIndex.current = grants.findIndex(
        (candidate) => candidate.id === grant.id,
      );
      remember(button);
      setChosen(grant);
    },
    close: () => {
      planFocus("invoker");
      setChosen(null);
    },
  };
}

/** `Connected apps`: every active approval is its own row, disconnected on its own. */
export function ConnectedApplicationsSection(props: SectionProperties) {
  const { grants, timeZone, hydrated, submittingIntent, failed } = props;
  const flow = useDisconnectFlow(props);
  const disconnecting = submittingIntent === intent;
  return (
    <section
      ref={flow.section}
      aria-labelledby="connected-applications-heading"
      className="flex flex-col gap-4 pt-5 md:pt-6"
    >
      <h2
        id="connected-applications-heading"
        ref={flow.heading}
        tabIndex={-1}
        className="text-lg leading-snug font-semibold"
      >
        Connected apps
      </h2>
      {grants.length === 0 ? (
        <p className="text-sm text-muted-foreground">No connected apps</p>
      ) : (
        <ul aria-label="Connected apps">
          {grants.map((grant) => (
            <ConnectedApplicationRow
              key={grant.id}
              grant={grant}
              timeZone={timeZone}
              busy={submittingIntent !== null}
              hydrated={hydrated}
              onDisconnect={flow.open}
            />
          ))}
        </ul>
      )}
      {failed && !disconnecting ? (
        <p role="alert" className="text-sm text-destructive">
          Couldn’t disconnect. Try again.
        </p>
      ) : null}
      <DisconnectDialog
        grant={flow.chosen}
        timeZone={timeZone}
        busy={disconnecting}
        cancelRef={flow.cancel}
        onClose={flow.close}
      />
    </section>
  );
}
