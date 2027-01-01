// What the runtime asked a page that is gone: a file's call fails at once, the question for the
// vault's password is put to the next page. What failed for want of a page is told of its return.

import { expect, test, vi } from "vitest";
import { PageFilesHub } from "../src/page-files.js";
import type { FramePort } from "../src/page-protocol.js";

function page(hub: PageFilesHub) {
  const sent: { id: number }[] = [];
  let hear = (_: { data: unknown }) => {};
  const port = {
    addEventListener: (_: string, listener: typeof hear) => {
      hear = listener;
    },
    postMessage: (data: string) => sent.push(JSON.parse(data)),
  } as unknown as FramePort;
  const close = hub.serve(port);
  const answer = (value: unknown) => hear({ data: JSON.stringify({ id: sent.at(-1)?.id, value }) });
  return { sent, close, answer };
}

const spec = { backend: "page-opfs", root: "a" } as never;

test("a page that goes fails the calls it was asked, and only those", async () => {
  const hub = new PageFilesHub();
  const first = page(hub);
  const asked = hub.call(spec, "stats", []);
  const second = page(hub);
  const other = hub.call(spec, "stats", []);
  first.close();
  await expect(asked).rejects.toThrow("kept by a browser");
  second.answer("there");
  expect(await other).toBe("there");
});

test("the question for the vault's password goes on to the next page", async () => {
  const hub = new PageFilesHub();
  const first = page(hub);
  const asked = hub.vault({} as never);
  first.close();
  const second = page(hub);
  const third = page(hub);
  second.close();
  expect(third.sent).toEqual(first.sent);
  third.answer({ value: "key" });
  expect(await asked).toEqual({ value: "key" });
  third.close();
  await expect(hub.vault({} as never)).rejects.toThrow("The vault is locked");
});

test("a page that comes after a failure for want of one is told, once", async () => {
  const hub = new PageFilesHub();
  hub.onReturn = vi.fn();
  page(hub).close();
  expect(hub.onReturn).not.toHaveBeenCalled();
  await expect(hub.call(spec, "stats", [])).rejects.toThrow("kept by a browser");
  page(hub);
  page(hub);
  expect(hub.onReturn).toHaveBeenCalledTimes(1);
});
