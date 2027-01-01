// Which views the runtime brings to the front on this page: those the workbench asks of every page,
// and, in the member's own view, only those this page asked for itself.

import type { ClientStub } from "@statewalker/webrun-views";
import { expect, it, vi } from "vitest";
import { focusRequest, PAGE, passOver, runOn, takesKeys } from "../../src/shell/workbench.js";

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

it("passes over what was asked of all the member's pages before this one, not what it asked", () => {
  passOver(10);
  // however late the member's view arrives
  expect(focusRequest({ focus: { id: "editor:resource://w/a.md", n: 10 } }, true)).toBeUndefined();
  expect(focusRequest({ focus: { id: "outline", n: 9, page: PAGE } }, true)).toBe("outline");
  expect(focusRequest({ focus: { id: "search", n: 11 } }, true)).toBe("search");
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

it("gives the keys to the view a command shows, once, unless the person went on elsewhere", async () => {
  const client = { run: vi.fn(async () => ({ ok: true })) } as unknown as ClientStub;
  const asked = { focus: { id: "search", n: 1, page: PAGE, ran: true } };
  Object.assign(window, { matchMedia: () => ({ matches: false }) });
  takesKeys(asked); // what was asked before
  runOn(client, "workbench", "run", { command: "x/show" });
  expect(takesKeys(asked)).toBe(true);
  expect(takesKeys(asked)).toBe(false);
  runOn(client, "workbench", "run", { command: "x/show" });
  await new Promise((done) => setTimeout(done));
  dispatchEvent(new Event("keydown"));
  expect(takesKeys(asked)).toBe(false);
  // an answer to a dialog goes on with its command; Cancel does not
  runOn(client, "workbench", "answer", { id: 1, choice: "cancel" });
  expect(takesKeys(asked)).toBe(false);
  runOn(client, "workbench", "answer", { id: 1, choice: "ok" });
  expect(takesKeys(asked)).toBe(true);
  // a file clicked just before the command comes first: the keys wait for the
  // command's own view
  runOn(client, "workbench", "run", { command: "x/show" });
  const clicked = { focus: { id: "editor:resource://w/a.md", n: 2, page: PAGE, own: true } };
  expect(takesKeys(clicked)).toBe(false);
  expect(takesKeys(asked)).toBe(true);
  // what a view's own question was answered for (a chart put into a page) takes them
  runOn(client, "workbench", "answer", { id: 1, choice: "ok" });
  expect(takesKeys(clicked)).toBe(true);
});
