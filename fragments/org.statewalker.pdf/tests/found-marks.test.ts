// @vitest-environment jsdom
// How long the marks of a PDF's page stay: the page is drawn only while it is near the view.

import { act, renderHook } from "@testing-library/react";
import { expect, test } from "vitest";
import { useFound } from "../client/found.js";

const WORD = "lamp";
const now = <T>(value: T) => ({ wait: (then: (value: T) => void) => then(value) });
const engine = {
  getPageGeometry: () =>
    now({
      runs: [
        {
          charStart: 0,
          rect: { x: 0, y: 0, width: 40, height: 12 },
          glyphs: [...WORD].map((_, i) => ({ x: i * 10, y: 0, width: 10, height: 12, flags: 0 })),
        },
      ],
    }),
  getTextSlices: () => now([...WORD]),
};

test("a press takes the marks away, also once their page is scrolled away", () => {
  const view = document.body.appendChild(document.createElement("div"));
  const pdf = { pages: [{}] };
  const { result, unmount } = renderHook(() => useFound(engine as never, pdf as never));
  const show = () => act(() => result.current.show(1, { pattern: WORD }, () => {}));
  show();
  expect(result.current.shown?.matches).toHaveLength(1);
  // the page's layer, each time it is drawn; nothing is told when it goes
  act(() => result.current.watch(view));
  act(() => result.current.watch(view));
  act(() => void view.dispatchEvent(new Event("pointerdown")));
  expect(result.current.shown).toBeUndefined();
  unmount();
});
