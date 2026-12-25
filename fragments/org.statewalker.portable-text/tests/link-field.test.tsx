// @vitest-environment jsdom
// The field for a link's address (client/suggest.tsx, Ctrl+K): what Enter writes, whether or not
// the files were already found.

import { EditorProvider, PortableTextEditable, useEditor } from "@portabletext/editor";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Links, Target } from "../client/links.js";
import { schemaDefinition } from "../client/schema.js";
import { LinkField } from "../client/suggest.js";

beforeEach(() => {
  Range.prototype.getClientRects ??= () => [] as never;
});
afterEach(cleanup);

const LAMP: Target = { key: "a", label: "Lamp room", href: "Lamp%20room.md" };

async function field(targets: (text: string) => Promise<Target[]>) {
  let editor: ReturnType<typeof useEditor> | undefined;
  // the editor drops what it is told before it has taken its first value
  const ready = vi.fn();
  const Take = () => {
    const own = useEditor();
    editor = own;
    useEffect(() => own.on("ready", ready).unsubscribe, [own]);
    return null;
  };
  const span = { _type: "span", _key: "s", text: "Hello", marks: [] };
  const block = { _type: "block", _key: "b", style: "normal", markDefs: [], children: [span] };
  const point = (offset: number) => ({
    path: [{ _key: "b" }, "children", { _key: "s" }],
    offset,
  });
  const close = vi.fn();
  render(
    <EditorProvider initialConfig={{ schemaDefinition, initialValue: [block] }}>
      <Take />
      <PortableTextEditable />
      <LinkField
        edited={{ at: { anchor: point(0), focus: point(5) }, rect: new DOMRect() }}
        links={{ targets } as unknown as Links}
        close={close}
      />
    </EditorProvider>,
  );
  await waitFor(() => expect(ready).toHaveBeenCalled());
  const input = screen.getByRole("textbox", { name: "Link" });
  const type = (value: string) => act(async () => fireEvent.change(input, { target: { value } }));
  const enter = () => act(async () => fireEvent.keyDown(input, { key: "Enter" }));
  const links = () =>
    ((editor?.getSnapshot().context.value ?? []) as { markDefs?: { href: string }[] }[]).flatMap(
      (b) => (b.markDefs ?? []).map((d) => d.href),
    );
  return { type, enter, links, close };
}

test("Enter before the files are found waits for them", async () => {
  let answer: (found: Target[]) => void = () => {};
  const { type, enter, links, close } = await field(() => new Promise((done) => (answer = done)));
  await type("Lamp room");
  await enter();
  expect(close).not.toHaveBeenCalled();
  await act(async () => answer([LAMP]));
  await waitFor(() => expect(links()).toEqual(["Lamp%20room.md"]));
  await waitFor(() => expect(close).toHaveBeenCalled());
});

test("another name typed meanwhile is the one that counts", async () => {
  const answers: ((found: Target[]) => void)[] = [];
  const { type, enter, links } = await field(() => new Promise((done) => answers.push(done)));
  await type("Lam");
  await enter();
  await type("Lamp");
  await act(async () => answers[0]?.([LAMP]));
  expect(links()).toEqual([]);
});

test("a file is found by its path too; an address nobody has is written so that it stays a link", async () => {
  const asked = vi.fn(async (text: string) => (text === "Rooms/Lamp room" ? [LAMP] : []));
  const one = await field(asked);
  await one.type("Rooms/Lamp room");
  await one.enter();
  await waitFor(() => expect(one.links()).toEqual(["Lamp%20room.md"]));
  cleanup();
  const other = await field(asked);
  await other.type("./My plans (old)/a.md");
  await other.enter();
  await waitFor(() => expect(other.links()).toEqual(["./My%20plans%20%28old%29/a.md"]));
  expect(asked).toHaveBeenCalledTimes(1);
});
