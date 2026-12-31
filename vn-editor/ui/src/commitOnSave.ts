/** Fields that write what is typed only when they are left, and Ctrl+S
 * (`saveKey.ts`), which must not miss it. */
import { useEffect, useRef } from "react";

const waiting = new Set<() => void>();

/** For a field that writes its value only when it is left: `commit` is what
 * leaving it writes. It must do nothing when nothing was typed. */
export function useCommitOnSave(commit: () => void): void {
  const now = useRef(commit);
  now.current = commit;
  useEffect(() => {
    const run = () => now.current();
    waiting.add(run);
    return () => { waiting.delete(run); };
  }, []);
}

/** Write what is typed in every such field. */
export function commitTyped(): void {
  for (const commit of [...waiting]) commit();
}
