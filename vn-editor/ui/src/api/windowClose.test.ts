import { beforeEach, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({
  calls: [] as [string, unknown?][],
  close: null as null | ((event: { payload: number }) => void),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (...call: [string, unknown?]) => { host.calls.push(call); }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_name: string, handler: typeof host.close) => {
    host.close = handler;
    return () => { host.close = null; };
  }),
}));

import { tauriApi } from "./real";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
beforeEach(() => { host.calls = []; host.close = null; });

it("says at once that it has heard the request, and closes only after a yes", async () => {
  let answer!: (close: boolean) => void;
  const stop = tauriApi.onWindowClose!(() => new Promise((resolve) => { answer = resolve; }));
  await settle();
  expect(host.calls).toEqual([["window_close_watch", { on: true }]]);
  host.close!({ payload: 7 });
  await settle();
  expect(host.calls.slice(1)).toEqual([["window_close_heard", { request: 7 }]]);
  answer(false);
  await settle();
  expect(host.calls).toHaveLength(2);
  host.close!({ payload: 8 });
  answer(true);
  await settle();
  expect(host.calls.slice(2)).toEqual([["window_close_heard", { request: 8 }], ["editor_close"]]);
  stop();
  await settle();
  expect(host.calls.at(-1)).toEqual(["window_close_watch", { on: false }]);
  expect(host.close).toBeNull();
});

it("an error in the page does not keep the window open", async () => {
  tauriApi.onWindowClose!(async () => { throw new Error("broken"); });
  await settle();
  host.close!({ payload: 1 });
  await settle();
  expect(host.calls.at(-1)).toEqual(["editor_close"]);
});

it("a subscriber gone before the host was told leaves nothing behind", async () => {
  tauriApi.onWindowClose!(async () => false)();
  await settle();
  expect(host.calls).toEqual([]);
  expect(host.close).toBeNull();
});
