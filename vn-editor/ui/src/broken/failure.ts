/** Playwright fails a test whose page logs this without saying it expects it (e2e/test.ts). */
export const BROKEN_LOG = "[vn-editor] could not be shown:";

/** Broken again this soon after "Try again", a place is not worth another try. */
export const AGAIN_MS = 10_000;
const retriedAt = new Map<string, number>();

export function brokenAgain(place: string, at: number): boolean {
  return at - (retriedAt.get(place) ?? -Infinity) < AGAIN_MS;
}
export function noteRetry(place: string, at = Date.now()) {
  retriedAt.set(place, at);
}

export function errorText(error: unknown, stack: string): string {
  const own = error instanceof Error ? error.stack ?? "" : "";
  const head = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  // Chrome puts the message into the stack, WebKit does not.
  return [own.includes(head) ? own : [head, own].filter(Boolean).join("\n"), stack.trim()].filter(Boolean).join("\n\n");
}
