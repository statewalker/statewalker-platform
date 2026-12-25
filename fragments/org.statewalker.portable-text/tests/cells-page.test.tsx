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
/** What stands in a wall: the frame, and what the wall lets it show. */
function inWall(wall: HTMLIFrameElement | null) {
  const page = new DOMParser().parseFromString(wall?.srcdoc ?? "", "text/html");
  const frame = page.querySelector("iframe") as HTMLIFrameElement;
  const policy = page.querySelector("meta")?.content;
  return { src: frame.getAttribute("src") ?? "", sandbox: frame.getAttribute("sandbox"), policy };
}
/** The window in a wall: jsdom draws no `srcdoc`, so a stand-in. */
const windows = new WeakMap<HTMLIFrameElement, Window>();
function windowIn(wall: HTMLIFrameElement): Window {
  let frame = windows.get(wall);
  if (!frame) {
    frame = document.body.appendChild(document.createElement("iframe")).contentWindow as Window;
    windows.set(wall, frame);
    Object.defineProperty(wall, "contentWindow", { value: { frames: [frame] } });
  }
  return frame;
}
const say = (from: HTMLIFrameElement | null, data: unknown, origin?: string) =>
  act(async () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data,
        origin: origin ?? new URL(inWall(from).src).origin,
        source: from && windowIn(from),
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
  const { origin, hostname } = new URL(inWall(frame).src);
  expect(origin).not.toBe(location.origin);
  expect(hostname).toMatch(/^sbx-[0-9a-f]{16}\.localhost$/);
  expect(new URL(inWall(result()).src).origin).toBe(origin);
  expect(inWall(frame).sandbox).toBe("allow-scripts allow-same-origin");
  const post = vi.spyOn(windowIn(frame), "postMessage").mockImplementation(() => {});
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

test("each frame's wall lets it show its own page and no other", async () => {
  await note().tell();
  for (const frame of [running(), result()]) {
    const { src, policy } = inWall(frame);
    expect(policy).toBe(
      `default-src 'none'; style-src 'unsafe-inline'; frame-src ${src.replace(/#.*/, "")}`,
    );
  }
});

test("the cells hear of the page's new theme", async () => {
  await note().tell();
  const frame = running() as HTMLIFrameElement;
  const post = vi.spyOn(windowIn(frame), "postMessage").mockImplementation(() => {});
  await say(frame, { type: "ready" });
  document.head.append(
    Object.assign(document.createElement("style"), { textContent: ".dark body { color: white }" }),
  );
  await act(async () => document.documentElement.classList.add("dark"));
  expect(post).toHaveBeenLastCalledWith(
    expect.objectContaining({ theme: expect.objectContaining({ color: "rgb(255, 255, 255)" }) }),
    expect.anything(),
  );
  document.documentElement.classList.remove("dark");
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
