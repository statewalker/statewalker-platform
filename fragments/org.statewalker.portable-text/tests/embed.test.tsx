// @vitest-environment jsdom
// A note shown inside another (client/static.tsx) in the editor over a real document: its text and
// that of a part of it, which follow their file; a note that holds itself, one that isn't there and
// one that holds many; and what is written stays as it was.

import { EditorView } from "@codemirror/view";
import type { ClientRenderer, InstanceContext } from "@statewalker/core.sdk/client";
import { callsIn } from "@statewalker/system.files/embedded-calls";
import { slotOf } from "@statewalker/system.files/embeds";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { activate } from "../client/client.js";
import { MAX_EMBEDS } from "../client/static.js";

let dispose: (() => void) | undefined;
beforeEach(() => {
  // jsdom has no layout, nor what watches it
  Range.prototype.getClientRects ??= () => [] as never;
  class Watches {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= Watches as never;
  globalThis.IntersectionObserver ??= Watches as never;
});
afterEach(() => {
  dispose?.();
  cleanup();
});

const at = (path: string) => `resource://p/${path}`;
async function opened(
  files: Record<string, string>,
  path: string,
  embed?: InstanceContext["embed"],
) {
  type Define = Parameters<ClientRenderer["define"]>;
  let make: Define[1] | undefined;
  activate({ define: (...args: Define) => (make = args[1]) } as unknown as ClientRenderer);
  const watched = new Map<string, Set<() => void>>();
  const open = vi.fn(async () => undefined);
  const written: string[] = [];
  /** How long the next read of a file takes (ms). */
  const slow = { next: 0 };
  const reads: string[] = [];
  const context = {
    open,
    embed,
    run: async (id: string, { uri = "" }: { uri?: string }) =>
      id === "system.files/find-files"
        ? { projects: [{ uri: at(""), paths: Object.keys(files) }] }
        : { exists: uri.slice(at("").length) in files },
    content: {
      read: async (uri: string) => {
        const bytes = new TextEncoder().encode(files[uri.slice(at("").length)]);
        reads.push(uri);
        const wait = slow.next;
        slow.next = 0;
        if (wait) await new Promise((r) => setTimeout(r, wait));
        return bytes;
      },
    },
    watch(uri: string, changed: () => void) {
      const its = watched.get(uri) ?? new Set();
      watched.set(uri, its.add(changed));
      return () => its.delete(changed);
    },
    write: (_field: string, value: string) => written.push(value),
    set: (_field: string, value: string) => written.push(value),
    action: vi.fn(),
  } as unknown as InstanceContext;
  const made = (await act(
    async () =>
      make?.({ text: files[path] ?? "", uri: at(path), placeholder: "" }, context) as never,
  )) as unknown as { element: HTMLElement; dispose(): void };
  document.body.append(made.element);
  dispose = () => {
    act(() => made.dispose());
    made.element.remove();
  };
  const change = (name: string, text: string) =>
    act(async () => {
      files[name] = text;
      for (const changed of watched.get(at(name)) ?? []) changed();
    });
  const watching = () => [...watched.values()].reduce((n, its) => n + its.size, 0);
  return { open, written, reads, slow, change, watching, close: () => dispose?.() };
}
const inside = (name: string | RegExp) => screen.findByRole("region", { name });

test("a note and a part of one are shown, and follow their file", async () => {
  const { change, written, watching, close } = await opened(
    {
      "a.md": "# A\n\n![Roof](rooms/roof.md)\n\n![Costs](rooms/roof.md#costs)\n",
      "rooms/roof.md":
        "---\nx: 1\n---\n# Roof\n\nSlates.\n\n## Costs\n\n| What | Price |\n| --- | --- |\n| Slate | 40 |\n\n## Later\n\nPaint.\n",
    },
    "a.md",
  );
  await screen.findByText("Slates.");
  const [whole, part] = await waitFor(() => {
    const [first, second] = screen.getAllByRole("region", { name: "roof" });
    if (!first || !second) throw new Error("two are shown");
    return [first, second];
  });
  await within(part).findByText("roof › Costs");
  within(whole).getByText("Paint.");
  expect(within(part).queryByText("Paint.")).toBeNull();
  within(part).getByRole("cell", { name: "Slate" });
  await change("rooms/roof.md", "# Roof\n\nTiles.\n");
  await within(whole).findByText("Tiles.");
  // the part went away with its heading
  await within(part).findByText("Not found");
  expect(written).toEqual([]);
  expect(watching()).toBe(2);
  close();
  dispose = undefined;
  await waitFor(() => expect(watching()).toBe(0));
});

test("the links and pictures of a shown note are read from where it is", async () => {
  const { open } = await opened(
    {
      "a.md": "![Roof](rooms/roof.md)\n",
      "rooms/roof.md": "See the [hall](hall.md) and ![the plan](plan.md) here.\n\n[top](#x)\n",
      "rooms/hall.md": "",
      "rooms/plan.md": "",
    },
    "a.md",
  );
  const click = async (name: string) => {
    const link = await screen.findByText(name);
    await act(async () => fireEvent.click(link));
  };
  await click("hall");
  expect(open).toHaveBeenLastCalledWith(at("rooms/hall.md"), { newTab: false });
  await click("the plan");
  expect(open).toHaveBeenLastCalledWith(at("rooms/plan.md"), { newTab: false });
  await click("top");
  expect(open).toHaveBeenLastCalledWith(at("rooms/roof.md"), {
    newTab: false,
    place: { section: "x" },
  });
  await click("roof");
  expect(open).toHaveBeenLastCalledWith(at("rooms/roof.md"), { newTab: false });
});

test("notes that hold one another are drawn once, and one that isn't there says so until it is", async () => {
  const { change } = await opened(
    {
      "a.md": "![b](b.md)\n\n![gone](gone.md)\n",
      "b.md": "In b.\n\n![a](a.md)\n",
    },
    "a.md",
  );
  const b = await inside("b");
  await within(b).findByText("In b.");
  await waitFor(() => expect(screen.getAllByRole("region")).toHaveLength(3));
  const gone = await inside("gone");
  await within(gone).findByText("Not found");
  await change("gone.md", "Here now.\n");
  await within(gone).findByText("Here now.");
});

test("an answer that comes late doesn't take the place of a newer one", async () => {
  const { change, slow } = await opened({ "a.md": "![b](b.md)\n", "b.md": "First.\n" }, "a.md");
  await screen.findByText("First.");
  slow.next = 900;
  await change("b.md", "Second.\n");
  await act(() => new Promise((r) => setTimeout(r, 400)));
  await change("b.md", "Third.\n");
  await screen.findByText("Third.");
  await act(() => new Promise((r) => setTimeout(r, 700)));
  expect(screen.queryByText("Second.")).toBeNull();
  screen.getByText("Third.");
});

test("a note shown many times is read once, up to its first letters", async () => {
  const long = `Start.\n\n${"Some words here.\n\n".repeat(3000)}End.\n`;
  const { change, reads } = await opened(
    { "a.md": "![b](b.md)\n\n".repeat(15), "b.md": long },
    "a.md",
  );
  await waitFor(() => expect(screen.getAllByText("Start.")).toHaveLength(15), { timeout: 5000 });
  expect(screen.queryByText("End.")).toBeNull();
  expect(screen.getAllByText("There is more in this note")).toHaveLength(15);
  expect(reads).toHaveLength(1);
  await change("b.md", "Short.\n");
  await waitFor(() => expect(screen.getAllByText("Short.")).toHaveLength(15), { timeout: 5000 });
  expect(reads).toHaveLength(2);
  // fifteen long notes drawn: 2 s alone, more than the default 5 s beside other suites on CI
}, 30_000);

test("notes that hold many others end the page's work early", async () => {
  const many = "![x](x.md)\n\n![y](y.md)\n\n![z](z.md)\n\n";
  const files = { "a.md": many.repeat(10), "x.md": many, "y.md": many, "z.md": many.repeat(9) };
  const { watching } = await opened(files, "a.md");
  await waitFor(() => expect(watching()).toBe(MAX_EMBEDS));
});

test("a `view` block and a file are places the page fills; their code stays within reach", async () => {
  const places = new Map<string, HTMLElement>();
  const stop = vi.fn();
  const text =
    "```view\ncommand: x/search\nargs: { q: roof }\n```\n\n![Plan](rooms/plan.pdf#a)\n\nSee ![that](rooms/plan.pdf).\n\n```view\nnot a call\n```\n";
  const { written, open, close } = await opened({ "a.md": text }, "a.md", (element, slot) => {
    places.set(slot, element);
    return () => stop(slot);
  });
  // the names the runtime finds in the same text
  const names = [...new Set(callsIn(text, at("a.md")).map(slotOf))];
  await waitFor(() => expect([...places.keys()]).toEqual(names.slice(0, 2)));
  expect(names[0]).toBe(slotOf({ command: "x/search", args: { q: "roof" } }));
  const code = () =>
    screen
      .queryAllByLabelText("Code")
      .map((c) => EditorView.findFromDOM(c as HTMLElement)?.state.doc.toString());
  expect(code()).toEqual(["not a call"]);
  fireEvent.click(screen.getByRole("button", { name: "Show code" }));
  expect(code()).toHaveLength(2);
  // code that comes to name a call stays under the person's hands
  const [, unnamed] = screen.getAllByLabelText("Code") as HTMLElement[];
  unnamed?.focus();
  const typed = EditorView.findFromDOM(unnamed as HTMLElement);
  await act(async () =>
    typed?.dispatch({ changes: { from: 0, to: typed.state.doc.length, insert: "command: x/o" } }),
  );
  await waitFor(() => expect(places.size).toBe(3));
  expect(document.activeElement).toBe(unnamed);
  // what is pasted in a view is not the note's
  const heard = vi.fn();
  document.body.addEventListener("paste", heard);
  fireEvent.paste(places.get(names[1] as string) as Element);
  document.body.removeEventListener("paste", heard);
  expect(heard).not.toHaveBeenCalled();
  written.length = 0;
  // among words, its name
  fireEvent.click(screen.getByText("that"));
  await waitFor(() => expect(open).toHaveBeenCalledWith(at("rooms/plan.pdf"), expect.anything()));
  expect(written).toEqual([]);
  close();
  dispose = undefined;
  await waitFor(() => expect(stop).toHaveBeenCalledTimes(3));
});
