import { normalizeTitle } from "@narrowleaf/domain/normalize-title";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type SubmitEvent,
} from "react";
import { useActionData, useFetcher, useNavigate } from "react-router";
import type { action } from "../routes/clarify.tsx";
import { fieldErrorMessage } from "./clarify-messages.ts";
import { readClarifyResult, type ClarifyFeedback } from "./clarify-result.ts";
import { useConnectionState } from "./connection-state.ts";
import { useAnnounce } from "./status-announcement.tsx";

function draftOf(feedback: ClarifyFeedback): string {
  return "draft" in feedback ? feedback.draft : "";
}

function messageOf(feedback: ClarifyFeedback): string | null {
  return "message" in feedback ? feedback.message : null;
}

/** Moves on when the answer says this capture is gone, and ends the session when it says so. */
function useAnswerEffects(answer: unknown, feedback: ClarifyFeedback): void {
  const navigate = useNavigate();
  const { markSessionEnded } = useConnectionState();
  useEffect(() => {
    if (feedback.kind === "gone") void navigate("/inbox");
    if (feedback.kind === "session-ended") markSessionEnded();
  }, [answer]);
}

/**
 * The Clarify form's state. The answer is the fetcher's, or a plain form's own (`useActionData`),
 * and the wording stays in the field through every failure.
 */
export function useClarifyForm() {
  const fetcher = useFetcher<typeof action>();
  const actionData = useActionData<typeof action>();
  const announce = useAnnounce();
  const { offline, sessionEnded } = useConnectionState();
  const answer = fetcher.data ?? actionData;
  const feedback = readClarifyResult(answer);
  const [text, setText] = useState(draftOf(feedback));
  const [localMessage, setLocalMessage] = useState<string | null>(null);
  const inputReference = useRef<HTMLInputElement>(null);
  const pending = fetcher.state !== "idle";
  const held = pending || offline || sessionEnded;
  const needsAttention = feedback.kind === "field" || feedback.kind === "retry";
  useAnswerEffects(answer, feedback);
  useEffect(() => {
    if (needsAttention) inputReference.current?.focus();
  }, [answer]);

  return {
    fetcher,
    text,
    pending,
    held,
    needsAttention,
    inputReference,
    message: localMessage ?? messageOf(feedback),
    failed: feedback.kind === "retry" && localMessage === null,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      setText(event.currentTarget.value);
      setLocalMessage(null);
    },
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => {
      if (held) {
        event.preventDefault();
        return;
      }
      const normalized = normalizeTitle(text);
      if (normalized.ok) return;
      const copy = fieldErrorMessage(normalized.error);
      event.preventDefault();
      setLocalMessage(copy);
      inputReference.current?.focus();
      announce(copy);
    },
  };
}
