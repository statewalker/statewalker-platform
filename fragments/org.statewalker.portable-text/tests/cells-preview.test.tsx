// @vitest-environment jsdom
// The live cells of a Markdown preview (client/cells/preview.tsx): each is drawn in its place, by
// the same pieces as the rich-text editor's.

import { act, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { drawCells } from "../client/cells/preview.js";

const TEXT = "# A\n\n```js cell\n1 + 1\n```\n\n```js cell echo\n2 + 2\n```\n";
const place = () => document.body.appendChild(document.createElement("div"));

test("asks before it runs them, then draws each in its place", async () => {
  const host = place();
  const places = [place(), place()];
  const cells = drawCells({ ask: true, host });
  await act(async () => cells.show(TEXT, places));
  expect(host.querySelector("iframe")).toBeNull();
  const [run] = screen.getAllByRole("button", { name: "Run the cells of this note" });
  await act(async () => run?.click());
  expect(host.querySelector("iframe")).not.toBeNull();
  // the code of an echo cell stays in view
  expect(places.map((p) => p.querySelector("pre")?.textContent)).toEqual([undefined, "2 + 2"]);
  expect(places.every((p) => p.querySelector("iframe"))).toBe(true);
  // places that are not of this text are left as they are
  await act(async () => cells.show(TEXT, places.slice(1)));
  expect(places[1]?.querySelector("iframe")).toBeNull();
  await act(async () => cells.dispose());
  expect(host.childNodes).toHaveLength(0);
});
