// @vitest-environment jsdom
// The page's side of a note's cells (client/cells/page.tsx): the frames it makes, whom it listens
// to, and when nothing runs. The frames themselves run in a browser (apps/notes, `run.ts browser`).

import type { PortableTextBlock } from "@portabletext/editor";
import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { CellBlock, CellsOfNote, type Tell } from "../client/cells/page.js";

afterEach(() => {
  cleanup();
  document.head.replaceChildren();
});

const CELL = [
  { _type: "code", _key: "c1", language: "js cell", code: "1 + 1" },
] as unknown as PortableTextBlock[];

function note(ask = false) {
  const tell = createRef<Tell | undefined>() as { current: Tell | undefined };
  render(
    <CellsOfNote ask={ask} tell={tell}>
      <CellBlock id="c1" empty={false} echo={false} code={<pre>1 + 1</pre>} />
    </CellsOfNote>,
  );
  return { tell: (blocks = CELL, front = "") => act(async () => tell.current?.(blocks, front)) };
}
const running = () => screen.queryByTitle<HTMLIFrameElement>("The note's cells");
const result = () => screen.queryByTestId<HTMLIFrameElement>("pt-cell");
const say = (from: HTMLIFrameElement | null, data: unknown, origin?: string) =>
  act(async () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data,
        origin: origin ?? new URL(from?.src ?? "").origin,
        source: from?.contentWindow ?? null,
      }),
    );
  });

test("a note without a cell has no frame that runs any", async () => {
  const { tell } = note();
  await tell([]);
  expect(running()).toBeNull();
});

test("the cells run on an origin that is not the page's, and are told each change once", async () => {
  const { tell } = note();
  await tell();
  const frame = running() as HTMLIFrameElement;
  const { origin, hostname } = new URL(frame.src);
  expect(origin).not.toBe(location.origin);
  expect(hostname).toMatch(/^sbx-[0-9a-f]{16}\.localhost$/);
  expect(new URL(result()?.src ?? "").origin).toBe(origin);
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
  const post = vi.spyOn(frame.contentWindow as Window, "postMessage").mockImplementation(() => {});
  await tell();
  expect(post).not.toHaveBeenCalled(); // it doesn't listen yet
  await say(frame, { type: "ready" });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith(
    expect.objectContaining({ type: "note", cells: [{ id: "c1", mode: "js", code: "1 + 1" }] }),
    origin,
  );
  await tell();
  expect(post).toHaveBeenCalledTimes(1);
  await tell(CELL, "---\ngrant: 1\n---");
  expect(post).toHaveBeenCalledTimes(2);
});

test("a result is as high as its own frame says, within bounds; no other is believed", async () => {
  await note().tell();
  const height = () => result()?.style.height;
  await say(result(), { type: "height", height: 120 });
  expect(height()).toBe("120px");
  await say(running(), { type: "height", height: 300 });
  await say(result(), { type: "height", height: 300 }, "https://example.org");
  await say(result(), { type: "height", height: "300" });
  await say(result(), null);
  expect(height()).toBe("120px");
  await say(result(), { type: "height", height: 1e9 });
  expect(height()).toBe("4000px");
});

test("nothing runs before the reader says so, when the setting asks", async () => {
  await note(true).tell();
  expect(running()).toBeNull();
  expect(result()).toBeNull();
  await act(async () => screen.getByRole("button", { name: /Run the cells/ }).click());
  expect(running()).not.toBeNull();
  expect(result()).not.toBeNull();
});

test("a page with no separate address says why nothing runs", async () => {
  const meta = Object.assign(document.createElement("meta"), { name: "sandbox-origin" });
  // an "origin apart" that is not one
  meta.content = "http://localhost:3000/{id}";
  document.head.append(meta);
  await note().tell();
  expect(running()).toBeNull();
  screen.getByText(/no separate address/);
});

test("the code is out of view until asked for", async () => {
  await note().tell();
  expect(screen.queryByText("1 + 1")).toBeNull();
  await act(async () => screen.getByRole("button", { name: "Show code" }).click());
  screen.getByText("1 + 1");
});
