// A fragment installed at run time ends the Workers it loads (statewalker-platform#819): what the
// host's loader is told, and in which order. The scenario on the hosts is devkit.app.node's
// tests/fragment-supervisor.test.ts.

import { expect, test } from "vitest";
import { forwardingLoader } from "../src/forwarding-loader.js";

/** A host that notes what it is told; an end takes a moment. */
function host(ends = true) {
  const told: string[] = [];
  const loader = forwardingLoader(
    {
      forward: async (id, _code, _name, request) => {
        told.push(`fetch ${id} ${new URL(request.url).pathname}`);
        return new Response("ok");
      },
      call: async (id, _code, _name, method) => void told.push(`${method} ${id}`),
      end: async (id) => {
        told.push(`end ${id}`);
        await new Promise((r) => setTimeout(r, 5));
      },
    },
    ends,
  );
  const get = (id: string) => loader.get(id, () => ({ mainModule: "m.js", modules: {} }));
  return { told, get };
}
type Handle = ReturnType<ReturnType<typeof host>["get"]>;
const fetching = (worker: Handle, path: string) =>
  worker
    .getEntrypoint()
    .fetch(`http://x/${path}`)
    .then(
      () => "answered",
      (e: Error) => e.message,
    );

test("a Worker called and ended at once is ended after its call", async () => {
  const { told, get } = host();
  const worker = get("a");
  const call = fetching(worker, "1");
  worker.dispose?.();
  await call;
  expect(told).toEqual(["fetch a /1", "end a"]);
});

test("a call after the end waits for it, and is not sent when its handle is ended meanwhile", async () => {
  const { told, get } = host();
  get("a").dispose?.();
  const next = fetching(get("a"), "2");
  const cancelled = get("a");
  const never = fetching(cancelled, "3");
  cancelled.dispose?.();
  expect(await never).toBe('The loaded Worker "a" was ended');
  expect(await next).toBe("answered");
  expect(told).toEqual(["end a", "end a", "fetch a /2"]);
});

test("a handle used again can be ended again; one that was not ends nothing more", async () => {
  const { told, get } = host();
  const worker = get("a");
  worker.dispose?.();
  worker.dispose?.();
  await fetching(worker, "1");
  worker.dispose?.();
  expect(told).toEqual(["end a", "fetch a /1", "end a"]);
});

test("where the host ends none, a handle has no dispose", () => {
  expect(host(false).get("a").dispose).toBeUndefined();
});
