import {
  graphemeLength,
  normalizeTitle,
} from "@narrowleaf/domain/normalize-title";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type SubmitEvent,
  type RefObject,
} from "react";
import { useActionData, useFetcher, useNavigate } from "react-router";
import type { action } from "../routes/inbox.tsx";
import { captureCounter } from "./capture-counter.ts";
import {
  browserStorage,
  readCaptureDraft,
  writeCaptureDraft,
} from "./capture-drafts.ts";
import {
  capturedAnnouncement,
  emptyMessage,
  failedMessage,
  fieldErrorMessage,
  tooLongMessage,
} from "./capture/capture-messages.ts";
import { chooseCaptureMessage } from "./capture/choose-capture-message.ts";
import { mergeFailedText } from "./capture/merge-failed-text.ts";
import { nextCaptureId } from "./capture/next-capture-id.ts";
import { shouldFocusOnLoad } from "./capture/should-focus-on-load.ts";
import { useConnectionState } from "./connection-state.ts";
import { useAnnounce } from "./status-announcement.tsx";

type CaptureFormParameters = {
  captureId: string;
  onLaterPage: boolean;
  /** Keys the draft, so each person on a shared device has their own. */
  ownerId: string;
};

type ActionData = ReturnType<typeof useActionData<typeof action>>;
type Result = ReturnType<typeof useFetcher<typeof action>>["data"];

type Starting = {
  text: string;
  validationMessage: string | null;
  failed: boolean;
};

const generateId = () => crypto.randomUUID();

/** A 422 from a form submitted without JavaScript: the text comes back, and so does the message. */
function startingState(actionData: ActionData): Starting {
  const none = { text: "", validationMessage: null, failed: false };
  if (actionData === undefined || !("fieldErrors" in actionData)) return none;
  const message = actionData.fieldErrors["title"];
  return {
    text: actionData.values["title"] ?? "",
    validationMessage:
      message === emptyMessage || message === tooLongMessage ? message : null,
    failed: message === failedMessage,
  };
}

/** The form's state: the text, the id it will send, and which message to show. */
function useCaptureFields(loaderId: string, starting: Starting) {
  const [text, setText] = useState(starting.text);
  const [captureId, setCaptureId] = useState(loaderId);
  const [failedText, setFailedText] = useState<string | null>(null);
  const [validationMessage, setValidationMessage] = useState(
    starting.validationMessage,
  );
  const [failed, setFailed] = useState(starting.failed);
  return {
    text,
    setText,
    captureId,
    setCaptureId,
    failedText,
    setFailedText,
    validationMessage,
    setValidationMessage,
    failed,
    setFailed,
  };
}

type Fields = ReturnType<typeof useCaptureFields>;

type OutcomeContext = {
  fields: Fields;
  submittedText: string;
  inputRef: RefObject<HTMLInputElement | null>;
  announce: (message: string) => void;
  /** Makes the saved draft equal the text, or removes it when the text is empty. */
  saveDraft: (text: string) => void;
  markSessionEnded: () => void;
};

/** Puts the failed text back in the field, ahead of anything typed meanwhile, and focuses it. */
function restoreFailedText({
  fields,
  submittedText,
  inputRef,
  saveDraft,
}: OutcomeContext): void {
  // Anything typed while the save was in flight stays, after the text that failed.
  const merged = mergeFailedText(submittedText, fields.text);
  fields.setFailedText(submittedText);
  fields.setText(merged);
  fields.setCaptureId(
    nextCaptureId({
      currentId: fields.captureId,
      failedText: submittedText,
      text: merged,
      afterSuccess: false,
      generate: generateId,
    }),
  );
  fields.setValidationMessage(null);
  saveDraft(merged);
  inputRef.current?.focus();
}

function applyFailure(context: OutcomeContext): void {
  restoreFailedText(context);
  context.fields.setFailed(true);
  context.announce(failedMessage);
}

/** The banner is the message, so there's no `Couldn't save that` and no announcement here. */
function applySessionEnded(context: OutcomeContext): void {
  restoreFailedText(context);
  context.fields.setFailed(false);
  context.markSessionEnded();
}

function applySuccess(
  { fields, announce, saveDraft }: OutcomeContext,
  title: string,
): void {
  fields.setFailedText(null);
  fields.setCaptureId(
    nextCaptureId({
      currentId: fields.captureId,
      failedText: null,
      text: fields.text,
      afterSuccess: true,
      generate: generateId,
    }),
  );
  // Text typed while the save was in flight stays; an empty field removes the draft.
  saveDraft(fields.text);
  announce(capturedAnnouncement(title));
}

type OutcomeInputs = OutcomeContext & { result: Result; onLaterPage: boolean };

/** Runs once per result from the server: `fetcher.data` changes identity every time. */
function useCaptureOutcome(inputs: OutcomeInputs): void {
  const navigate = useNavigate();
  const { result, onLaterPage } = inputs;
  useEffect(() => {
    if (result === undefined) return;
    if ("ok" in result) {
      applySuccess(inputs, result.task.title);
      // A later page has no pending row, so go where the new row is.
      if (onLaterPage) void navigate("/inbox");
      return;
    }
    if ("error" in result && result.error === "session-ended") {
      applySessionEnded(inputs);
      return;
    }
    applyFailure(inputs);
  }, [result]);
}

type SubmitContext = {
  fields: Fields;
  inputRef: RefObject<HTMLInputElement | null>;
  submittedText: RefObject<string>;
  announce: (message: string) => void;
  /** Saving is on hold: a capture is in flight, or the browser is offline or signed out. */
  held: boolean;
};

/**
 * Runs before React Router's own submit handler, which reads the form's values in the same
 * event, so clearing the field through state here doesn't empty what is sent.
 */
function submitCapture(
  event: SubmitEvent<HTMLFormElement>,
  { fields, inputRef, submittedText, announce, held }: SubmitContext,
): void {
  if (held) {
    event.preventDefault();
    return;
  }
  const normalized = normalizeTitle(fields.text);
  if (!normalized.ok) {
    const copy = fieldErrorMessage(normalized.error);
    event.preventDefault();
    fields.setFailed(false);
    fields.setValidationMessage(copy);
    inputRef.current?.focus();
    announce(copy);
    return;
  }
  submittedText.current = fields.text;
  fields.setFailedText(null);
  fields.setText("");
  fields.setFailed(false);
  fields.setValidationMessage(null);
  inputRef.current?.focus();
}

function changeCaptureText(
  event: ChangeEvent<HTMLInputElement>,
  fields: Fields,
  saveDraft: (text: string) => void,
): void {
  const value = event.currentTarget.value;
  fields.setText(value);
  saveDraft(value);
  fields.setValidationMessage(null);
  fields.setCaptureId((currentId) =>
    nextCaptureId({
      currentId,
      failedText: fields.failedText,
      text: value,
      afterSuccess: false,
      generate: generateId,
    }),
  );
}

function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);
  return hydrated;
}

/**
 * The draft is written on every change and restored once on mount, when the field is empty
 * (a form returned by the server with text in it wins). It's the browser's storage, so it's
 * only touched in handlers and effects: the server render never reads it.
 */
function useCaptureDraft(ownerId: string, fields: Fields) {
  const saveDraft = (text: string) => {
    const storage = browserStorage();
    if (storage !== null) writeCaptureDraft(storage, ownerId, text);
  };
  useEffect(() => {
    if (fields.text !== "") return;
    const storage = browserStorage();
    if (storage === null) return;
    const draft = readCaptureDraft(storage, ownerId);
    if (draft !== "") fields.setText(draft);
  }, []);
  return saveDraft;
}

/**
 * Puts the cursor in the field once the page has loaded, so typing starts at once. Only a device
 * with a precise pointer: on a phone it would raise the keyboard before the person asks for it. It
 * leaves alone a page that already has focus somewhere, and a later page of the list, where the
 * person is paging and not capturing.
 */
function useFocusOnLoad(
  inputRef: RefObject<HTMLInputElement | null>,
  onLaterPage: boolean,
): void {
  useEffect(() => {
    const focus = shouldFocusOnLoad({
      onLaterPage,
      precisePointer: window.matchMedia("(pointer: fine)").matches,
      activeElement: document.activeElement,
      body: document.body,
    });
    if (focus) inputRef.current?.focus();
  }, []);
}

export function useCaptureForm({
  captureId: loaderId,
  onLaterPage,
  ownerId,
}: CaptureFormParameters) {
  const fetcher = useFetcher<typeof action>({ key: "capture" });
  const starting = startingState(useActionData<typeof action>());
  const fields = useCaptureFields(loaderId, starting);
  const inputRef = useRef<HTMLInputElement>(null);
  const submittedText = useRef("");
  const announce = useAnnounce();
  const hydrated = useHydrated();
  const saveDraft = useCaptureDraft(ownerId, fields);
  useFocusOnLoad(inputRef, onLaterPage);
  const { offline, sessionEnded, markSessionEnded } = useConnectionState();
  const pending = fetcher.state !== "idle";
  const blocked = offline || sessionEnded;
  const [autoFocus] = useState(
    starting.validationMessage !== null || starting.failed,
  );
  useCaptureOutcome({
    result: fetcher.data,
    onLaterPage,
    fields,
    submittedText: submittedText.current,
    inputRef,
    announce,
    saveDraft,
    markSessionEnded,
  });
  const length = graphemeLength(fields.text);
  const { showCounter, overLimit } = captureCounter(length);
  const { message, invalid } = chooseCaptureMessage({
    overLimit,
    validationMessage: fields.validationMessage,
    failed: fields.failed,
  });
  return {
    fetcher,
    text: fields.text,
    captureId: fields.captureId,
    pending,
    blocked,
    message,
    invalid,
    length,
    showCounter,
    overLimit,
    hydrated,
    autoFocus,
    inputRef,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      changeCaptureText(event, fields, saveDraft);
    },
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => {
      submitCapture(event, {
        fields,
        inputRef,
        submittedText,
        announce,
        held: pending || blocked,
      });
    },
  };
}
