import { useEffect, useState } from "react";

/** A pause of the stage that lasts longer than this is explained. */
const LONG_PAUSE_MS = 1000;

/** True once `paused` has held for a second. */
export function useLongPause(paused: boolean): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    if (!paused) return;
    const timer = window.setTimeout(() => setLong(true), LONG_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [paused]);
  return long;
}
