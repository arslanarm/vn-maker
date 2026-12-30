import { useLayoutEffect, useRef, useState } from "react";

/** Whether the title is cut off by its box; a half pixel of rounding is not truncation. */
export function titleIsTruncated(scrollWidth: number, clientWidth: number): boolean {
  return scrollWidth > clientWidth + 0.5;
}

/** A one-line title that shows the full text on hover only when it is cut off. */
export function TruncatedTitle({ text, testId }: { text: string; testId?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [truncated, setTruncated] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      setTruncated(titleIsTruncated(element.scrollWidth, element.clientWidth));
      // How wide the text is uncut: the narrow top bar never leaves it less than a
      // part of that, nor more. (jsdom has no such measure.)
      const range = document.createRange();
      range.selectNodeContents(element);
      const whole = range.getBoundingClientRect?.().width;
      if (whole) element.style.setProperty("--title-whole", `${Math.ceil(whole)}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    void document.fonts?.ready.then(measure).catch(() => undefined);
    return () => observer?.disconnect();
  }, [text]);
  return (
    <strong
      ref={ref}
      data-testid={testId}
      role="heading"
      aria-level={1}
      title={truncated ? text : undefined}
      tabIndex={truncated ? 0 : undefined}
    >
      {text}
    </strong>
  );
}
