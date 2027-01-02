// @vitest-environment jsdom
// A presentation's speaker notes in PPTX Editor, as the page shows it: what is typed is kept,
// whatever file it is and however the document is left.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { start } from "../client/client.js";
import { withNotesMaster } from "../client/notes-master.js";
import PptxPresentation from "../client/pptx.js";
import { CanEdit, PrepareSave } from "../src/api.js";
import { makePowerPoint } from "../src/make/powerpoint.js";

// jsdom loads no stylesheet
vi.mock("../client/engine-styles.js", () => ({ loadStyles: async () => {} }));
// and lays nothing out
beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(cleanup);

const deck = async () =>
  (await makePowerPoint("# Harbour\n\n## Costs\n\n- Tiles\n", async () => undefined)).bytes;
const notesIn = (bytes: Uint8Array) =>
  Object.entries(unzipSync(bytes))
    .filter(([name]) => /notesSlides\/[^/]+\.xml$/.test(name))
    .map(([, part]) => [...strFromU8(part).matchAll(/<a:t>([^<]*)</g)].map((m) => m[1]).join(""));

let documents = 0;
/** PPTX Editor with the file `bytes`, as made here without a notes master. */
async function show(bytes: Uint8Array, uri = `resource://notes/${++documents}.pptx`) {
  const write = vi.fn(async (_uri: string, _bytes: Uint8Array) => {});
  const run = vi.fn(async (id: string) => {
    if (id === CanEdit.id) return { editable: true };
    return id === PrepareSave.id ? { state: "ready", version: "kept" } : {};
  });
  start({ run, content: { read: async () => bytes, write } } as never);
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation((() => ({
    uri,
    title: "a.pptx",
    rev: "1",
  })) as never);
  const view = render(
    <PptxPresentation
      {...({ client, surfaceId: uri, props: {}, node: {} } as unknown as ComponentProps)}
    />,
  );
  const field = () => view.container.querySelector<HTMLElement>(".pptx-notes__text");
  await waitFor(() => expect(field()?.getAttribute("contenteditable")).toBe("plaintext-only"), {
    timeout: 10_000,
  });
  return {
    uri,
    write,
    view,
    text: () => field()?.textContent,
    field: () => field() as HTMLElement,
    type(text: string, more = {}) {
      const at = field() as HTMLElement;
      at.textContent = text;
      fireEvent.input(at, more);
    },
    async save() {
      fireEvent.keyDown(field() as HTMLElement, { key: "s", ctrlKey: true });
      await waitFor(() => expect(write).toHaveBeenCalled());
      return write.mock.calls.at(-1)?.[1] as Uint8Array;
    },
  };
}
const pause = (ms = 700) => act(() => new Promise((next) => setTimeout(next, ms)));

test("notes are typed in a presentation that had none, and saved", async () => {
  const d = await show(await deck());
  d.type("Say hello");
  await pause();
  expect(d.text()).toBe("Say hello");
  expect(notesIn(await d.save())).toEqual(["Say hello"]);
}, 20_000);

test("notes typed just before the document is closed are there when it is opened again", async () => {
  const bytes = await deck();
  const first = await show(bytes);
  first.type("First words");
  await pause();
  first.type("First words and the last ones");
  first.view.unmount();
  const again = await show(bytes, first.uri);
  await waitFor(() => expect(again.text()).toBe("First words and the last ones"));
  // not saved by a closing that was drawn: with nothing else edited either
  const other = await show(bytes);
  other.type("Only these");
  other.view.unmount();
  const back = await show(bytes, other.uri);
  await waitFor(() => expect(back.text()).toBe("Only these"));
}, 20_000);

test("a word being composed stays in the field until it is chosen", async () => {
  const d = await show(await deck());
  fireEvent.compositionStart(d.field());
  d.type("ni hao", { isComposing: true });
  const node = d.field().firstChild;
  await pause(2500); // the browser's draft is due, too
  expect(d.field().firstChild).toBe(node);
  d.field().textContent = "你好";
  fireEvent.compositionEnd(d.field());
  expect(notesIn(await d.save())).toEqual(["你好"]);
}, 20_000);

test("a notes master is added to a presentation without one, and nothing else changes", async () => {
  const bytes = await deck();
  const made = withNotesMaster(bytes);
  const [before, after] = [unzipSync(bytes), unzipSync(made)];
  const changed = Object.keys(after).filter(
    (name) => !before[name] || strFromU8(before[name]) !== strFromU8(after[name] as Uint8Array),
  );
  expect(changed.sort()).toEqual([
    "[Content_Types].xml",
    "ppt/_rels/presentation.xml.rels",
    "ppt/notesMasters/_rels/notesMaster1.xml.rels",
    "ppt/notesMasters/notesMaster1.xml",
    "ppt/presentation.xml",
    "ppt/theme/theme2.xml",
  ]);
  for (const name of changed)
    expect(
      new DOMParser()
        .parseFromString(strFromU8(after[name] as Uint8Array), "application/xml")
        .getElementsByTagName("parsererror"),
      name,
    ).toHaveLength(0);
  expect(strFromU8(after["ppt/presentation.xml"] as Uint8Array)).toMatch(
    /<\/p:sldMasterIdLst><p:notesMasterIdLst>.*<p:sldIdLst/s,
  );
  // one that has it, and what is no presentation, stay as they are
  expect(withNotesMaster(made)).toBe(made);
  const junk = new Uint8Array([1, 2, 3]);
  expect(withNotesMaster(junk)).toBe(junk);
});
