// The download of the set's PDFs: a connection that breaks off does not fail the whole run.

import { afterEach, expect, it, vi } from "vitest";
import { download } from "./set/download.js";

afterEach(() => vi.unstubAllGlobals());

const answers = (...all: (() => Response)[]) => {
  const fetched = vi.fn(async () => (all.shift() as () => Response)());
  vi.stubGlobal("fetch", fetched);
  return fetched;
};
const broken = () => {
  throw new TypeError("fetch failed");
};
const bytes = () => new Response(new Uint8Array([1, 2]));

it("tries again after a connection that broke off and a server that failed", async () => {
  const fetched = answers(broken, () => new Response("", { status: 503 }), bytes);
  expect([...(await download("https://pdfs.test/a", [0, 0]))]).toEqual([1, 2]);
  expect(fetched).toHaveBeenCalledTimes(3);
});

it("gives up after its tries, and at once where it is refused", async () => {
  answers(broken, broken);
  await expect(download("https://pdfs.test/a", [0])).rejects.toThrow("fetch failed");
  const fetched = answers(() => new Response("", { status: 404, statusText: "Not Found" }));
  await expect(download("https://pdfs.test/a", [0])).rejects.toThrow("404 Not Found");
  expect(fetched).toHaveBeenCalledTimes(1);
});
