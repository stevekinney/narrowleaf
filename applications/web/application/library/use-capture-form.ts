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
  capturedAnnouncement,
  emptyMessage,
  failedMessage,
  fieldErrorMessage,
  tooLongMessage,
} from "./capture/capture-messages.ts";
import { chooseCaptureMessage } from "./capture/choose-capture-message.ts";
import { mergeFailedText } from "./capture/merge-failed-text.ts";
import { nextCaptureId } from "./capture/next-capture-id.ts";
import { useAnnounce } from "./status-announcement.tsx";

type CaptureFormParameters = {
  captureId: string;
  onLaterPage: boolean;
  /** Named by the contract; the drafts the connection banners add are keyed by it. */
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
};

function applyFailure({
  fields,
  submittedText,
  inputRef,
  announce,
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
  fields.setFailed(true);
  inputRef.current?.focus();
  announce(failedMessage);
}

function applySuccess(
  { fields, announce }: OutcomeContext,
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
    applyFailure(inputs);
  }, [result]);
}

type SubmitContext = {
  fields: Fields;
  inputRef: RefObject<HTMLInputElement | null>;
  submittedText: RefObject<string>;
  announce: (message: string) => void;
  pending: boolean;
};

/**
 * Runs before React Router's own submit handler, which reads the form's values in the same
 * event, so clearing the field through state here doesn't empty what is sent.
 */
function submitCapture(
  event: SubmitEvent<HTMLFormElement>,
  { fields, inputRef, submittedText, announce, pending }: SubmitContext,
): void {
  if (pending) {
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
): void {
  const value = event.currentTarget.value;
  fields.setText(value);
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

export function useCaptureForm({
  captureId: loaderId,
  onLaterPage,
}: CaptureFormParameters) {
  const fetcher = useFetcher<typeof action>({ key: "capture" });
  const starting = startingState(useActionData<typeof action>());
  const fields = useCaptureFields(loaderId, starting);
  const inputRef = useRef<HTMLInputElement>(null);
  const submittedText = useRef("");
  const announce = useAnnounce();
  const hydrated = useHydrated();
  const pending = fetcher.state !== "idle";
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
    message,
    invalid,
    length,
    showCounter,
    overLimit,
    hydrated,
    autoFocus,
    inputRef,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      changeCaptureText(event, fields);
    },
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => {
      submitCapture(event, {
        fields,
        inputRef,
        submittedText,
        announce,
        pending,
      });
    },
  };
}
