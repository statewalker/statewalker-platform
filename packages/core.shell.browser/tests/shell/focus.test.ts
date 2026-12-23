// Which views the runtime brings to the front on this page: those the workbench asks of every page,
// and, in the member's own view, only those this page asked for itself.

import type { ClientStub } from "@statewalker/webrun-views";
import { expect, it, vi } from "vitest";
import { focusIn, PAGE, runOn } from "../../src/shell/workbench.js";

it("follows the workbench's focus, and the member's own when this page asked", () => {
  const every = { focus: { id: "editor", n: 1 } };
  expect(focusIn(every, false)).toEqual({ id: "editor", n: 1 });
  expect(focusIn({ focus: { id: "search", n: 2, page: PAGE } }, true)?.id).toBe("search");
  // another tab of the same member, or one left from before this page loaded
  expect(focusIn({ focus: { id: "search", n: 2, page: "other" } }, true)).toBeUndefined();
  expect(focusIn({ focus: null }, true)).toBeUndefined();
  expect(focusIn(undefined, false)).toBeUndefined();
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
