// The menus of a member who may not do everything (statewalker-platform#651): the menu bar, Ctrl+P,
// the keys and the bars leave out what they may not run; what one who only reads may run goes
// through their own view.

import type { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { onMayWrite } from "../../src/shell/member.js";
import { OnlyReadNote, pickOn, Workbench } from "../../src/shell/workbench.js";

const OWN = "workbench-dialogs-cleo";
const menus = {
  bar: [
    {
      id: "file",
      title: "File",
      items: [
        { command: "f/new", title: "New File…", key: "Alt+N", access: "write" },
        { command: "f/look", title: "Look", key: "Alt+L", access: "read" },
      ],
    },
    { id: "tools", title: "Tools", items: [{ command: "t/x", title: "Members", access: "admin" }] },
  ],
  commands: [{ command: "c/w", title: "Rebuild", access: "write" }],
};

function page(level: string | undefined) {
  const run = vi.fn();
  let at = level;
  const listeners = new Set<(id: string) => void>();
  const client = {
    surfaceIds: () => ["workbench", OWN],
    model: (id: string) => (id === OWN ? { level: at } : { menus }),
    run,
    onChange: (l: (id: string) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  } as unknown as ClientStub;
  render(
    <Workbench {...({ client, surfaceId: "workbench", props: {} } as unknown as ComponentProps)} />,
  );
  const becomes = (next: string) =>
    act(() => {
      at = next;
      for (const l of listeners) l(OWN);
    });
  return { run, becomes };
}
const commands = async () => {
  fireEvent.keyDown(document.body, { key: "p", ctrlKey: true });
  await screen.findByPlaceholderText("Find a command, a file, a chat…");
  return (await screen.findAllByRole("option")).map((o) => o.textContent);
};
const bar = () => screen.getAllByRole("menuitem").map((m) => m.textContent);

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  cleanup();
});

it("one who only reads is offered the reading commands, run through their own view", async () => {
  const { run } = page("read");
  expect(bar()).toEqual(["File"]);
  fireEvent.keyDown(document.body, { key: "n", altKey: true });
  expect(run).not.toHaveBeenCalled();
  expect(await commands()).toEqual(["LookFileAlt+L"]);
  fireEvent.keyDown(screen.getByPlaceholderText("Find a command, a file, a chat…"), {
    key: "Enter",
  });
  expect(run).toHaveBeenCalledWith(OWN, {
    name: "run",
    context: expect.objectContaining({ command: "f/look" }),
  });
});

it("an editor is not offered what administers; made an owner, they are, at once", async () => {
  const { run, becomes } = page("write");
  expect(bar()).toEqual(["File"]);
  becomes("admin");
  expect(bar()).toEqual(["File", "Tools"]);
  fireEvent.keyDown(document.body, { key: "n", altKey: true });
  expect(run).toHaveBeenCalledWith("workbench", expect.objectContaining({ name: "run" }));
  expect(await commands()).toHaveLength(4);
});

it("nothing is left out while the level is not known", async () => {
  page(undefined);
  expect(bar()).toEqual(["File", "Tools"]);
});

it("starts again once somebody who only read may write, and at no other change", () => {
  const listeners = new Set<() => void>();
  let level: string | undefined;
  const client = {
    surfaceIds: () => [OWN],
    model: () => ({ level }),
    onChange: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  } as unknown as ClientStub;
  const again = vi.fn();
  onMayWrite(client, again);
  const to = (next: string | undefined) => {
    level = next;
    for (const l of [...listeners]) l();
  };
  to("write");
  to("read");
  to(undefined); // the connection is made anew
  to("read");
  expect(again).not.toHaveBeenCalled();
  to("write");
  expect(again).toHaveBeenCalledTimes(1);
  to("read");
  to("admin");
  expect(again).toHaveBeenCalledTimes(1);
});

it("over a file nobody can change, the page says so, also to one who may write", () => {
  const files: Record<string, object> = {
    old: { text: "a", locked: true },
    mine: { text: "a", locked: false },
  };
  const client = {
    surfaceIds: () => [OWN, ...Object.keys(files)],
    model: (id: string) => files[id] ?? { level: "write" },
    onChange: () => () => undefined,
  } as unknown as ClientStub;
  render(<OnlyReadNote client={client} surfaceId="mine" />);
  expect(screen.queryByRole("note")).toBeNull();
  render(<OnlyReadNote client={client} surfaceId="old" />);
  expect(screen.getByRole("note").textContent).toMatch(/^Read-only/);
});

it("a key right after a click waits until the runtime took what was picked", async () => {
  const { run } = page("write");
  const ran = () => run.mock.calls.map(([, { name }]) => name);
  let taken = () => {};
  run.mockImplementationOnce(() => new Promise<void>((resolve) => (taken = resolve)));
  void pickOn({ run } as unknown as ClientStub, "explorer", "click", { uri: "a.md" });
  fireEvent.keyDown(document.body, { key: "n", altKey: true });
  await new Promise((r) => setTimeout(r, 20));
  expect(ran()).toEqual(["click"]);
  taken();
  await vi.waitFor(() => expect(ran()).toEqual(["click", "run"]));
  // nothing waits: at once
  fireEvent.keyDown(document.body, { key: "n", altKey: true });
  expect(ran()).toEqual(["click", "run", "run"]);
});
