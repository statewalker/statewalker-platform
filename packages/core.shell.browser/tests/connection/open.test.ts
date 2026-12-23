// A page's start: only a refusal of the runtime itself is "no access".

import { expect, it, vi } from "vitest";
import { NoAccess, openRuntime } from "../../src/connection/open.js";

const failing = (status?: number) =>
  Object.assign(new Error(`failed ${status}`), status ? { status } : {});

it("opens a runtime that is there, and makes one that is not", async () => {
  const create = vi.fn(async () => {});
  expect(await openRuntime(async () => "there", create)).toBe("there");
  expect(create).not.toHaveBeenCalled();
  const describe = vi.fn(async () => "made").mockRejectedValueOnce(failing(404));
  expect(await openRuntime(describe, create)).toBe("made");
  expect(create).toHaveBeenCalledOnce();
});

it("somebody the runtime refuses has no access", async () => {
  const opening = openRuntime(
    () => Promise.reject(failing(403)),
    () => Promise.reject(failing(403)),
  );
  await expect(opening).rejects.toBeInstanceOf(NoAccess);
});

it.each([404, 500, undefined])(
  "a failure with %s is told as it is, to a guest too",
  async (status) => {
    const opening = openRuntime(
      () => Promise.reject(failing(status)),
      () => Promise.reject(failing(403)),
    );
    await expect(opening).rejects.toThrow(`failed ${status}`);
    await expect(opening).rejects.not.toBeInstanceOf(NoAccess);
  },
);
