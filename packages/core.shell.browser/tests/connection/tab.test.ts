// A page whose platform runs in this tab: the worker relays its connections, and says when one ended
// (the runtime started again on other code), so that the page connects again.

import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  history.replaceState(null, "", "/");
});

it("a connection that the worker says ended calls its `onClose`, and no other's", async () => {
  history.replaceState(null, "", "/?host=browser&runtime=alice/a");
  const asked: { id: number; connect?: string; kind?: string }[] = [];
  let tell: (data: object) => void = () => {};
  vi.stubGlobal(
    "Worker",
    class {
      addEventListener(_: string, listener: (e: { data: object }) => void) {
        tell = (data) => listener({ data });
        queueMicrotask(() => tell({ ready: true }));
      }
      postMessage(message: { id: number; connect?: string }) {
        asked.push(message);
        if (!message.connect)
          queueMicrotask(() =>
            tell({ id: message.id, status: 200, body: JSON.stringify({ token: "t" }) }),
          );
      }
    },
  );
  const { connect } = await import("../../src/connection/platform.js");
  const [views, events] = [vi.fn(), vi.fn()];
  await connect("alice/a", views);
  await connect("alice/a", events, "events");
  const [first, second] = asked.filter((m) => m.connect);
  expect(first?.id).not.toBe(second?.id);
  tell({ closed: second?.id });
  tell({ closed: second?.id });
  expect(views).not.toHaveBeenCalled();
  expect(events).toHaveBeenCalledOnce();
});
