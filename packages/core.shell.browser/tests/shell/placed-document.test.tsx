// A document worked in inside another view (a drawing in a note): its own tools, the keys and the
// menus that follow it, and the tab it is in again once it is left.

import type { EditorTool } from "@statewalker/core.sdk/client";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PanelId, TabId } from "../../src/shell/panel.js";
import { PlacedDocument } from "../../src/shell/placed-document.js";
import { pageTools } from "../../src/shell/tools.js";

const TAB = "editor:resource://notes/a.md#org.example/text";
const DRAWING = "slot:1:file:resource://notes/a.drawing";
const by = {};
const mine = {};
afterEach(() => {
  cleanup();
  act(() => {
    pageTools.retire(by);
    pageTools.retire(mine);
  });
});

const tool = (id: string, more: Partial<EditorTool> = {}): EditorTool => ({
  id,
  label: id,
  run: vi.fn(),
  ...more,
});

/** A note with a drawing in it, worked in; `left` is told when it is not any more. */
function note(left = vi.fn()) {
  const pen = tool("pen", { inHand: true, pressed: false, key: "N" });
  const keys = vi.fn();
  act(() => {
    pageTools.publish(TAB, by, [tool("bold")]);
    pageTools.inFront(TAB, true);
  });
  const shown = (drawing: boolean) => (
    // biome-ignore lint/a11y/noStaticElementInteractions: a text editor, which keeps the keys
    <div data-panel={TAB} onKeyDown={keys}>
      <TabId.Provider value={TAB}>
        <textarea aria-label="text" />
        {drawing && (
          <PanelId.Provider value={DRAWING}>
            <PlacedDocument surfaceId={DRAWING} left={left}>
              <button type="button">canvas</button>
            </PlacedDocument>
          </PanelId.Provider>
        )}
      </TabId.Provider>
    </div>
  );
  const { rerender } = render(shown(true));
  act(() => pageTools.publish(DRAWING, mine, [tool("undo"), pen]));
  const canvas = screen.getByRole("button", { name: "canvas" });
  return { left, pen, keys, canvas, close: () => rerender(shown(false)) };
}
const followed = () => pageTools.current()?.value.map((t) => t.id);

it("has its tools over and beside it, and its keys, which the text it is in does not get", () => {
  const { pen, keys, canvas } = note();
  expect(screen.getByRole("button", { name: "undo" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "pen" }));
  expect(pen.run).toHaveBeenCalledTimes(1);
  expect(followed()).toEqual(["bold"]);
  act(() => canvas.focus());
  expect(followed()).toEqual(["undo", "pen"]);
  fireEvent.keyDown(canvas, { key: "n" });
  expect(pen.run).toHaveBeenCalledTimes(2);
  expect(keys).not.toHaveBeenCalled();
  fireEvent.keyDown(canvas, { key: "q" });
  expect(keys).toHaveBeenCalledOnce();
});

it("stays the one followed when its tab comes to the front, and when other tabs close", () => {
  const { canvas } = note();
  act(() => canvas.focus());
  act(() => {
    pageTools.inFront(TAB, true);
    pageTools.keep([TAB]);
  });
  expect(followed()).toEqual(["undo", "pen"]);
  act(() => pageTools.keep([]));
  expect(followed()).toBeUndefined();
});

it("is left for the text around it, not for nothing or a menu", () => {
  const { canvas, left } = note();
  act(() => canvas.focus());
  act(() => canvas.blur());
  expect(left).not.toHaveBeenCalled();
  act(() => canvas.focus());
  act(() => screen.getByRole("textbox", { name: "text" }).focus());
  expect(left).toHaveBeenCalledOnce();
  expect(followed()).toEqual(["bold"]);
});

it("gone with the focus in it, its tab is worked in again", () => {
  const { canvas, close, left } = note();
  act(() => canvas.focus());
  act(close);
  expect(followed()).toEqual(["bold"]);
  expect(left).not.toHaveBeenCalled();
});
