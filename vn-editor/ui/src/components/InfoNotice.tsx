import { useEffect, useRef, type ReactNode } from "react";
import { createNoticeTimer, type NoticeTimer } from "./noticeTimer";

/** An information notice over the shell (#xxy9c2rp): closes itself after
 * about 4 s and lets clicks through to the preview; only its buttons take
 * them. The timer holds while the pointer is over a button or the focus is
 * inside. `resetKey` restarts the timer when the text changes. */
export function InfoNotice({ children, onExpire, resetKey }: { children: ReactNode; onExpire: () => void; resetKey: string }) {
  const timer = useRef<NoticeTimer | null>(null);
  const expire = useRef(onExpire);
  expire.current = onExpire;
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const created = createNoticeTimer(() => expire.current());
    timer.current = created;
    // A focus already inside (e.g. moved there before the text changed) holds it.
    if (box.current?.contains(document.activeElement)) created.pause("focus");
    return () => {
      created.dispose();
      if (timer.current === created) timer.current = null;
    };
  }, [resetKey]);

  return (
    <div
      ref={box}
      className="notice notice-info"
      role="status"
      data-testid="info-notice"
      onPointerOver={(event) => { if ((event.target as Element).closest("button")) timer.current?.pause("pointer"); }}
      onPointerOut={(event) => {
        const to = event.relatedTarget as Element | null;
        if ((event.target as Element).closest("button") && !to?.closest?.("[data-testid=info-notice] button")) timer.current?.resume("pointer");
      }}
      onFocus={() => timer.current?.pause("focus")}
      onBlur={(event) => { if (!box.current?.contains(event.relatedTarget as Node | null)) timer.current?.resume("focus"); }}
    >
      {children}
    </div>
  );
}
