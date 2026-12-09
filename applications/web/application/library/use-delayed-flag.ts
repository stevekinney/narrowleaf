import { useEffect, useState } from "react";

/** True once `active` has held for `delayMilliseconds`, and false the moment it stops. */
export function useDelayedFlag(
  active: boolean,
  delayMilliseconds: number,
): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(() => {
      setElapsed(true);
    }, delayMilliseconds);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [active, delayMilliseconds]);
  return active && elapsed;
}
