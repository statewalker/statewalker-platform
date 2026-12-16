// What a browser host adds, checked where there is no browser: importing ./backends registers
// "opfs" and "local", and "local" without a folder handle key is refused with the reason.

import { filesBackends, openFiles } from "@statewalker/core.runtime-storage";
import { expect, test } from "vitest";
import "../src/backends.js";

test("importing ./backends registers opfs and local", () => {
  expect(filesBackends()).toEqual(expect.arrayContaining(["opfs", "local"]));
});

test("local without a folder handle key is refused", async () => {
  await expect(openFiles({ backend: "local" } as never, {} as never)).rejects.toThrow(
    /needs a folder handle key/,
  );
});
