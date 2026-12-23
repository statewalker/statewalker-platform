// @vitest-environment jsdom
// The editor over a real document (client/client.tsx): opening a file changes nothing in it, and
// the Markdown its blocks can't hold is a field that writes to the document.

import type { ClientRenderer, InstanceContext } from "@statewalker/core.sdk/client";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { activate } from "../client/client.js";

const NOTE = "---\ntags: [plan]\n---\n\nTitle\n=====\n\n* a *star*\n\n- [ ] do it\n\n3. third\n";

let dispose: (() => void) | undefined;
beforeEach(() => {
  // jsdom has no layout: the editor asks where its selection is
  Range.prototype.getClientRects ??= () => [] as never;
});
afterEach(() => {
  dispose?.();
  cleanup();
});

async function opened(text: string) {
  type Define = Parameters<ClientRenderer["define"]>;
  let make: Define[1] | undefined;
  activate({ define: (...args: Define) => (make = args[1]) } as unknown as ClientRenderer);
  const written: string[] = [];
  const action = vi.fn();
  const context = {
    write: (_field: string, value: string) => written.push(value),
    set: (_field: string, value: string) => written.push(value),
    action,
  } as unknown as InstanceContext;
  const instance = await act(
    async () => make?.({ text, uri: "resource://a.md", placeholder: "" }, context) as never,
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
    act(async () => made.update({ text: next, uri: "resource://a.md", placeholder: "" }));
  return { written, action, update };
}
const later = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

test("opening a file and leaving it writes nothing", async () => {
  const { written } = await opened(NOTE);
  await later(500);
  expect(written).toEqual([]);
});

test("a ticked task is written, the rest of the file as it was", async () => {
  const { written } = await opened(NOTE);
  await act(async () => fireEvent.click(screen.getByRole("checkbox")));
  await waitFor(() => expect(written.at(-1)).toBe(NOTE.replace("- [ ]", "- [x]")), {
    timeout: 3000,
  });
});

test("the properties are a field; what is typed there is written when it is left", async () => {
  const { written } = await opened(NOTE);
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Properties" });
  expect(field.value).toBe("---\ntags: [plan]\n---");
  await act(async () => {
    field.focus();
    field.value = field.value.replace("plan", "roof");
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  await waitFor(() => expect(written.at(-1)).toBe(NOTE.replace("plan", "roof")), { timeout: 3000 });
});

test("Mod-S in such a field saves what is typed there", async () => {
  const { written, action } = await opened(NOTE);
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Markdown" });
  await act(async () => {
    field.focus();
    field.value = "5. fifth";
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true }),
    );
  });
  await waitFor(() => expect(action).toHaveBeenCalledWith("save"), { timeout: 3000 });
  expect(written.at(-1)).toBe(NOTE.replace("3. third", "5. fifth"));
});

test("another writer's text replaces the document, and is not written back respelled", async () => {
  const { written, update } = await opened(NOTE);
  await act(async () => fireEvent.click(screen.getByRole("checkbox")));
  await waitFor(() => expect(written).toHaveLength(1), { timeout: 3000 });
  const theirs = NOTE.replace("a *star*", "their *star*");
  await update(theirs);
  await screen.findByText("their", { exact: false });
  await later(600);
  expect(written).toHaveLength(1);
  await act(async () => fireEvent.click(screen.getByRole("checkbox")));
  await waitFor(() => expect(written.at(-1)).toBe(theirs.replace("- [ ]", "- [x]")), {
    timeout: 3000,
  });
});

test("what is typed in such a field is written without leaving it, and when the editor closes", async () => {
  const { written } = await opened(NOTE);
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Properties" });
  const type = (value: string) =>
    act(async () => {
      field.focus();
      field.value = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await type("---\ntags: [roof]\n---");
  await waitFor(() => expect(written.at(-1)).toBe(NOTE.replace("plan", "roof")), { timeout: 3000 });
  expect(document.activeElement).toBe(field);
  await type("---\ntags: [wall]\n---");
  dispose?.();
  dispose = undefined;
  expect(written.at(-1)).toBe(NOTE.replace("plan", "wall"));
});

test("another writer's text does not replace what is being typed", async () => {
  const { written, update } = await opened(NOTE);
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Properties" });
  const typed = "---\ntags: [roof]\n---";
  await act(async () => {
    field.focus();
    field.value = typed;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await update(NOTE.replace("a *star*", "their *star*"));
  await waitFor(() => expect(written.at(-1)).toBe(NOTE.replace("plan", "roof")), { timeout: 3000 });
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Properties" }).value).toBe(
    typed,
  );
});
