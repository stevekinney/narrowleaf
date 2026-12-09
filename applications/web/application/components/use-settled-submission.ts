import { useEffect, useRef, useState } from "react";
import { useNavigation } from "react-router";

/** What a Profile form submission left behind when its navigation went back to idle. */
export type SettledSubmission = {
  intent: string;
  serial: number;
  status: string | null;
  nameError: boolean;
};

/**
 * Says when a Profile form submission has finished, and how. Focus moves only on this signal, never
 * because a `status` value is in the URL: opening `/profile?status=name-saved` moves nothing.
 */
export function useSettledSubmission(outcome: {
  status: string | null;
  nameError: boolean;
}): SettledSubmission | null {
  const navigation = useNavigation();
  const submitted = useRef<string | null>(null);
  const [settled, setSettled] = useState<SettledSubmission | null>(null);
  const { status, nameError } = outcome;
  const idle = navigation.state === "idle";
  const intent = navigation.formData?.get("intent");

  useEffect(() => {
    if (!idle) {
      if (typeof intent === "string") submitted.current = intent;
      return;
    }
    const finished = submitted.current;
    if (finished === null) return;
    submitted.current = null;
    setSettled((previous) => ({
      intent: finished,
      serial: (previous?.serial ?? 0) + 1,
      status,
      nameError,
    }));
  }, [idle, intent, status, nameError]);

  return settled;
}
