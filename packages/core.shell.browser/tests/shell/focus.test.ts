// Which views the runtime brings to the front on this page: those the workbench asks of every page,
// and, in the member's own view, only those this page asked for itself.

import type { ClientStub } from "@statewalker/webrun-views";
import { expect, it, vi } from "vitest";
import { focusRequest, PAGE, runOn } from "../../src/shell/workbench.js";

it("follows the workbench's focus, and the member's own when this page asked", () => {
  expect(focusRequest({ focus: { id: "editor", n: 1 } }, false)).toBe("editor");
  const search = { focus: { id: "search", n: 2, page: PAGE } };
  expect(focusRequest(search, true)).toBe("search");
  // once: the model changes for other reasons, the dock is drawn again
  expect(focusRequest(search, true)).toBeUndefined();
  // another tab of the same member, or one left from before this page loaded
  expect(focusRequest({ focus: { id: "search", n: 3, page: "other" } }, true)).toBeUndefined();
  expect(focusRequest({ focus: null }, true)).toBeUndefined();
  expect(focusRequest(undefined, false)).toBeUndefined();
});

it("names this page with each command it runs, and with nothing else", () => {
  const run = vi.fn(async () => ({ ok: true }));
  const client = { run } as unknown as ClientStub;
  runOn(client, "workbench", "run", { command: "x/show" });
  expect(run).toHaveBeenLastCalledWith("workbench", {
    name: "run",
    context: { page: PAGE, command: "x/show" },
  });
  runOn(client, "workbench", "dismiss", { id: "n" });
  expect(run).toHaveBeenLastCalledWith("workbench", { name: "dismiss", context: { id: "n" } });
});
