import { afterEach, expect, it, vi } from "vitest";
import PocketBase from "pocketbase";
import { subscribeInbox } from "../../src/lib/api/messages";

vi.mock("../../src/lib/api/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/lib/api/core")>(),
  remoteBoot: async () => true,
}));

vi.mock("../../src/lib/pocketbase", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/lib/pocketbase")>(),
  pb: () => new PocketBase("http://127.0.0.1:8090"),
  sessionUserId: () => "inboxowner",
}));

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("stops the PocketBase reconnect timer when the inbox unsubscribes offline", async () => {
  vi.useFakeTimers();
  const opened = vi.fn();
  let failConnection: (() => void) | undefined;

  class RealtimeConnection extends EventTarget {
    onerror?: () => void;

    constructor() {
      super();
      opened();
      failConnection = () => this.onerror?.();
      queueMicrotask(() => this.dispatchEvent(new MessageEvent("PB_CONNECT", { lastEventId: "test-client" })));
    }

    close() {}
  }

  vi.stubGlobal("EventSource", RealtimeConnection);
  vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));

  const stop = await subscribeInbox(vi.fn());
  expect(stop).toBeTypeOf("function");
  expect(opened).toHaveBeenCalledTimes(1);
  failConnection?.();
  stop?.();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(opened).toHaveBeenCalledTimes(1);
});
