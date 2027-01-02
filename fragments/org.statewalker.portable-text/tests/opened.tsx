// The editor on a page of its own, over a text (client/client.tsx), as its tests use it.

import type { Editor } from "@portabletext/editor";
import type { ClientRenderer, EditorTool, InstanceContext } from "@statewalker/core.sdk/client";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, type Mock, vi } from "vitest";
import { activate } from "../client/client.js";
import type { RichTextEditorProps } from "../src/api.js";

/** The library's editor of the note last opened: what a person types reaches it as events. */
const { shown } = vi.hoisted(() => ({ shown: {} as { editor?: Editor } }));
vi.mock("@portabletext/editor/plugins", async (original) => {
  const plugins = await original<typeof import("@portabletext/editor/plugins")>();
  const { useEditor } = await import("@portabletext/editor");
  return {
    ...plugins,
    NodePlugin(props: Parameters<typeof plugins.NodePlugin>[0]) {
      shown.editor = useEditor();
      return plugins.NodePlugin(props);
    },
  };
});

let dispose: (() => void) | undefined;
beforeEach(() => {
  // jsdom has no layout: the editor asks where its selection is
  Range.prototype.getClientRects ??= () => [] as never;
  Element.prototype.scrollIntoView ??= () => {};
  // nor what watches it, for a table's handles
  class Watches {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= Watches as never;
  globalThis.IntersectionObserver ??= Watches as never;
});
/** Closes the note last opened. */
export const close = () => {
  dispose?.();
  dispose = undefined;
};
afterEach(() => {
  close();
  cleanup();
});

export async function opened(
  text: string,
  /** Props of the component; `embed` is the page's. */
  {
    embed,
    reading,
    open,
    ...props
  }: Partial<RichTextEditorProps> & Pick<InstanceContext, "embed" | "reading" | "open"> = {},
) {
  type Define = Parameters<ClientRenderer["define"]>;
  let make: Define[1] | undefined;
  activate({ define: (...args: Define) => (make = args[1]) } as unknown as ClientRenderer);
  const written: string[] = [];
  const action: Mock = vi.fn();
  /** The project's files, as the files' commands tell them. */
  const paths = ["plan.md", "notes/a.md"];
  const run: Mock = vi.fn(async (id: string, input: { uri?: string }) => {
    if (id === "system.files/find-files") return { projects: [{ uri: "resource://p/", paths }] };
    const path = input.uri?.slice("resource://p/".length) ?? "";
    if (id === "system.files/write") paths.push(path);
    return { exists: paths.includes(path) };
  });
  let tools: readonly EditorTool[] = [];
  let go: ((place: { startLine?: number; section?: string }) => void) | undefined;
  const context = {
    run,
    embed,
    reading,
    open,
    places: (to: typeof go) => (go = to),
    tools: (given: readonly EditorTool[]) => (tools = given),
    write: (_field: string, value: string) => written.push(value),
    set: (_field: string, value: string) => written.push(value),
    action,
  } as unknown as InstanceContext;
  const instance = await act(
    async () =>
      make?.({ text, uri: "resource://p/notes/a.md", placeholder: "", ...props }, context) as never,
  );
  const made = instance as unknown as {
    element: HTMLElement;
    update(props: object): void;
    dispose(): void;
  };
  document.body.append(made.element);
  dispose = () => {
    act(() => made.dispose());
    made.element.remove();
  };
  await screen.findByTestId("pt-editable");
  const update = (next: string) =>
    act(async () => made.update({ text: next, uri: "resource://p/notes/a.md", placeholder: "" }));
  /** The tool the page would show, and what it does when used there. */
  const tool = (id: string) => tools.find((t) => t.id === id);
  const use = (id: string) => act(async () => tool(id)?.run?.());
  /** Tells the library's editor what a person does in the text. */
  const send = (...events: Parameters<Editor["send"]>[0][]) =>
    act(async () => {
      for (const event of events) shown.editor?.send(event);
    });
  /** Types in the text: each letter apart, as a person does; a line's end is Enter. */
  const type = (words: string) =>
    send(
      ...[...words].map(
        (letter) =>
          (letter === "\n"
            ? { type: "insert.break" }
            : { type: "insert.text", text: letter }) as never,
      ),
    );
  const value = () => shown.editor?.getSnapshot().context.value ?? [];
  const snapshot = () => ({ selection: shown.editor?.getSnapshot().context.selection });
  /** Waits until the page has `markdown` of the note. */
  const becomes = (markdown: string) =>
    waitFor(() => expect(written.at(-1) ?? text).toBe(markdown), { timeout: 3000 });
  const page = made.element;
  return {
    editor: () => shown.editor as Editor,
    send,
    type,
    value,
    snapshot,
    becomes,
    page,
    go: () => go,
    written,
    action,
    run,
    update,
    tool,
    use,
    tools: () => tools.map((t) => t.id),
  };
}
export const later = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));
