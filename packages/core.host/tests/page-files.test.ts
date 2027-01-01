// What the runtime asked a page that is gone fails at once: a page that asked its person for the
// vault's password and was closed answers nobody, and the next page is asked anew.

import { expect, test } from "vitest";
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

test("a page that goes fails what it was asked, and only that", async () => {
  const hub = new PageFilesHub();
  const first = page(hub);
  const asked = hub.vault({} as never);
  const second = page(hub);
  const other = hub.vault({} as never);
  first.close();
  await expect(asked).rejects.toThrow("The vault is locked");
  second.answer({ value: "key" });
  expect(await other).toEqual({ value: "key" });
  second.close();
  await expect(hub.vault({} as never)).rejects.toThrow("The vault is locked");
});
