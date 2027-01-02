// @vitest-environment jsdom
// Editing a Word document, the engine replaced by a stand-in whose model is the document's text: what
// is unsaved, what a save writes, and what it asks first.

import type { DocxEditorController } from "@extend-ai/react-docx";
import type { DocumentOutline, EditorTool, GoToPlace } from "@statewalker/core.sdk/client";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { useCallback, useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { start } from "../client/client.js";
import { copies } from "../client/copies.js";
import DocumentViewer from "../client/document.js";
import { type StoredDraft, setDraftDatabase } from "../client/draft-store.js";
import { useEditing, useEditingTools } from "../client/editing.js";
import { Asked, type Opened, useSaving } from "../client/saving.js";
import { CanEdit, PrepareSave } from "../src/api.js";
import { LABELS, type LabelKey } from "../src/labels.js";
import { revisionOf } from "../src/revision.js";

const NOTE = `<w:r><w:footnoteReference w:id="2"/></w:r>`;
const word = (text: string, more = "") =>
  zipSync({
    "word/document.xml": strToU8(
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r>${more}</w:p></w:body></w:document>`,
    ),
  });
const xmlOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)["word/document.xml"] as Uint8Array);
/** The document's text, in however many runs. */
const textOf = (bytes: Uint8Array) =>
  [...xmlOf(bytes).matchAll(/<w:t[^>]*>([^<]*)</g)].map((m) => m[1]).join("");
const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer;

interface Paragraph {
  type: "paragraph";
  sourceXml?: string;
  children: { type: "image"; paintBounds?: object }[];
}
const shown = vi.hoisted(() => ({
  editor: {} as object,
  nodes: () => [] as Paragraph[],
}));
// the engine writes the text only: the note is left out
vi.mock("@extend-ai/react-docx", () => ({
  parseDocx: async (bytes: ArrayBuffer) => bytes,
  buildDocModel: async () => ({ nodes: shown.nodes() }),
  // it refuses a floating shape in a paragraph it writes anew, while it knows where it is painted
  serializeDocx: async (
    { nodes = [], text }: { nodes?: Paragraph[]; text?: string },
    bytes: ArrayBuffer,
  ) => {
    if (nodes.some((p) => !p.sourceXml && p.children.some((c) => c.paintBounds)))
      throw new Error("Inline image paint bounds require an inline layout frame");
    return buffer(word(text ?? textOf(new Uint8Array(bytes))));
  },
  useDocxEditor: () => {
    const [documentLoadNonce, load] = useState(0);
    const importDocxFile = useCallback(async () => load((n) => n + 1), []);
    return { ...shown.editor, documentLoadNonce, importDocxFile };
  },
  useDocxComments: () => ({ comments: [] }),
  useDocxTrackChanges: () => ({ trackedChanges: [] }),
  useDocxPageThumbnails: () => ({ thumbnails: [] }),
  // its text field keeps its keys and its input to itself
  DocxEditorViewer: () => (
    <div data-testid="pages">
      <textarea
        aria-label="text"
        onKeyDown={(e) => e.stopPropagation()}
        onInput={(e) => e.stopPropagation()}
      />
      <p data-docx-paragraph-host="true" contentEditable={false}>
        Around a picture
      </p>
    </div>
  ),
}));

/** What the viewer told the page. */
const told = vi.hoisted(() => ({
  goTo: undefined as GoToPlace | undefined,
  tools: [] as readonly EditorTool[],
  outline: undefined as DocumentOutline | undefined,
}));
vi.mock("@statewalker/core.shell.browser", async (original) => {
  const page = await original<typeof import("@statewalker/core.shell.browser")>();
  return {
    ...page,
    useDocument: (id: string, given: Partial<typeof told>) => {
      Object.assign(told, given);
      page.useDocument(id, given);
    },
  };
});

afterEach(() => {
  cleanup();
  shown.nodes = () => [];
});
const t = (key: LabelKey) => LABELS[key];
let documents = 0;

/** An open document of the file `original`; `prepared` answers the check before a save. */
async function open(
  original: Uint8Array,
  o: {
    editable?: boolean;
    uri?: string;
    refuses?: boolean;
    readOnly?: boolean;
    shown?: boolean;
    held?: boolean;
  } = {},
) {
  const uri = o.uri ?? `resource://notes/${++documents}.docx`;
  let disk = original;
  const prepared = { state: "ready", version: "kept" };
  const run = vi.fn(async (id: string, _args?: object) => {
    if (id === CanEdit.id) return { editable: o.editable ?? true };
    return { ...prepared };
  });
  const write = vi.fn(async (_uri: string, bytes: Uint8Array) => {
    disk = bytes;
  });
  start({ run, content: { read: vi.fn(async () => disk), write } } as never);
  const engine = { model: { text: "" }, isImporting: false };
  /** What the engine waits for before it gives its file. */
  const writing = { until: undefined as Promise<void> | undefined };
  const editor = () =>
    ({
      ...engine,
      getDocxBytes: async () => {
        if (o.refuses) throw new Error("Image paint fallback is unsupported for floating images.");
        const { text } = engine.model;
        await writing.until;
        return buffer(word(text));
      },
    }) as unknown as DocxEditorController;
  const props = (bytes: Uint8Array) => ({
    editor: editor(),
    file: { uri, name: "report.docx", bytes: buffer(bytes), readOnly: o.readOnly } as never,
    shown: o.shown,
  });
  const files = { now: props(original) };
  const hook = renderHook((p: typeof files.now) => useEditing(p.editor, p.file, t, p.shown), {
    initialProps: files.now,
  });
  const draw = () => {
    if (o.refuses)
      Object.assign(engine.model, { shape: { type: "image", floating: {}, paintBounds: {} } });
    files.now = { ...files.now, editor: editor() };
    hook.rerender(files.now);
  };
  /** The engine opens what it is given, or was given before. */
  const load = async (given?: Opened) => {
    await waitFor(() => expect(hook.result.current.opened).toBeDefined());
    const opened = given ?? (hook.result.current.opened as Opened);
    await act(async () => {
      engine.model = { text: textOf(new Uint8Array(opened.bytes)) };
      draw();
      hook.result.current.onImported(opened);
    });
  };
  await load();
  if (o.editable !== false && !o.readOnly && !o.held)
    await waitFor(() => expect(hook.result.current.editable).toBe(true));
  return {
    uri,
    bytes: buffer(original),
    run,
    write,
    prepared,
    hook,
    load,
    writing,
    get text() {
      return engine.model.text;
    },
    get now() {
      return hook.result.current;
    },
    edit(text: string) {
      engine.model = { text };
      draw();
    },
    /** The file as the page has it now. */
    file(bytes: Uint8Array) {
      disk = bytes;
      files.now = { ...files.now, file: props(bytes).file };
      hook.rerender(files.now);
    },
    /** Its tab comes to the front, or goes behind another. */
    show(shown: boolean) {
      files.now = { ...files.now, shown };
      hook.rerender(files.now);
    },
    save: () => act(() => hook.result.current.save()),
  };
}

test("shown inside another view a document is only read, and leaves unsaved edits to the editor", async () => {
  const original = word("Hello");
  const d = await open(original);
  d.edit("Hello there");
  d.hook.unmount();
  const shownIn = await open(original, { uri: d.uri, readOnly: true });
  expect(shownIn.run).not.toHaveBeenCalled();
  expect(shownIn.now.editable).toBe(false);
  expect(textOf(new Uint8Array(shownIn.now.opened?.bytes as ArrayBuffer))).toBe("Hello");
  shownIn.hook.unmount();
  const again = await open(original, { uri: d.uri });
  expect(textOf(new Uint8Array(again.now.opened?.bytes as ArrayBuffer))).toBe("Hello there");
});

test("a save checks the file, then writes the edits with what the engine leaves out", async () => {
  const original = word("Hello", NOTE);
  const d = await open(original);
  expect(d.now.unsaved).toBe(false);
  await d.save();
  expect(d.write).not.toHaveBeenCalled();
  d.edit("Hello there");
  expect(d.now.unsaved).toBe(true);
  await d.save();
  expect(d.run).toHaveBeenLastCalledWith(PrepareSave.id, { uri: d.uri, rev: revisionOf(original) });
  const saved = d.write.mock.calls[0]?.[1] as Uint8Array;
  expect(textOf(saved)).toBe("Hello there");
  expect(xmlOf(saved)).toContain("footnoteReference");
  expect(d.now.unsaved).toBe(false);
  // the change it made comes back, and is no news
  const { opened } = d.now;
  d.file(saved);
  expect(d.now.opened).toBe(opened);
  expect(d.now.question).toBeUndefined();
  // and the next save is of that file
  d.edit("Hello again");
  await d.save();
  expect(d.run).toHaveBeenLastCalledWith(PrepareSave.id, { uri: d.uri, rev: revisionOf(saved) });
  expect(xmlOf(d.write.mock.calls[1]?.[1] as Uint8Array)).toContain("footnoteReference");
});

test("a document with a floating text box is saved", async () => {
  shown.nodes = () => [
    { type: "paragraph", sourceXml: "<w:p/>", children: [{ type: "image", paintBounds: {} }] },
  ];
  const page = await open(word("One", NOTE));
  page.edit("One more");
  await act(() => page.now.save());
  expect(page.write).toHaveBeenCalledTimes(1);
  expect(textOf(page.write.mock.calls[0]?.[1] as Uint8Array)).toBe("One more");
});

test("a document is saved of which the engine refuses even the unedited file", async () => {
  shown.nodes = () => [
    { type: "paragraph", children: [{ type: "image", floating: {}, paintBounds: {} } as never] },
  ];
  const page = await open(word("One", NOTE));
  page.edit("One more");
  await act(() => page.now.save());
  expect(textOf(page.write.mock.calls[0]?.[1] as Uint8Array)).toBe("One more");
  expect(xmlOf(page.write.mock.calls[0]?.[1] as Uint8Array)).toContain("footnoteReference");
});

test("what was deleted and saved is back whole when it is undone and saved again", async () => {
  const page = await open(word("One", `${NOTE}<w:r><w:t> two</w:t></w:r>`));
  page.edit("");
  await act(() => page.now.save());
  const written = (n: number) => page.write.mock.calls[n]?.[1] as Uint8Array;
  expect(xmlOf(written(0))).not.toContain("footnoteReference");
  page.edit("One two");
  await act(() => page.now.save());
  expect(xmlOf(written(1))).toContain("footnoteReference");
  expect(textOf(written(1))).toBe("One two");
});

test("the paragraph of a floating text box is edited and saved, which the engine refuses", async () => {
  const page = await open(word("One", NOTE), { refuses: true });
  page.edit("One centred");
  await act(() => page.now.save());
  expect(textOf(page.write.mock.calls[0]?.[1] as Uint8Array)).toBe("One centred");
});

test("text being typed is unsaved before it is in the engine's model", async () => {
  const d = await open(word("Hello"));
  act(() => d.now.onTyped());
  expect(d.now.unsaved).toBe(true);
});

test("a file changed elsewhere is opened when nothing was edited, and asked about when something was", async () => {
  const d = await open(word("Hello"));
  d.file(word("Theirs"));
  await d.load();
  expect(d.now.question).toBeUndefined();
  d.edit("Mine");
  const other = word("Theirs again");
  d.file(other);
  render(<Asked editing={d.now} t={t} />);
  fireEvent.click(screen.getByRole("button", { name: LABELS["edit.keepMine"] }));
  await waitFor(() => expect(d.write).toHaveBeenCalledTimes(1));
  expect(d.run).toHaveBeenLastCalledWith(PrepareSave.id, { uri: d.uri, rev: revisionOf(other) });
  expect(textOf(d.write.mock.calls[0]?.[1] as Uint8Array)).toBe("Mine");
});

test("a save that finds another file asks, and theirs may be taken", async () => {
  const d = await open(word("Hello"));
  d.edit("Mine");
  d.prepared.state = "changed";
  await d.save();
  expect(d.write).not.toHaveBeenCalled();
  expect(d.now.question?.ask).toBe("conflict");
  expect(d.now.unsaved).toBe(true);
  act(() => d.now.takeTheirs());
  await d.load();
  expect(d.now.unsaved).toBe(false);
});

test("without a version the person is asked before the file is written", async () => {
  const d = await open(word("Hello"));
  d.edit("Mine");
  d.prepared.version = "failed";
  await d.save();
  expect(d.write).not.toHaveBeenCalled();
  render(<Asked editing={d.now} t={t} />);
  fireEvent.click(screen.getByRole("button", { name: LABELS["edit.saveAnyway"] }));
  await waitFor(() => expect(d.write).toHaveBeenCalledTimes(1));
});

test("a save that fails leaves the edits unsaved", async () => {
  const d = await open(word("Hello"));
  d.edit("Mine");
  d.write.mockRejectedValueOnce(new Error("no connection"));
  await d.save();
  expect(d.now.unsaved).toBe(true);
  await d.save();
  expect(d.write).toHaveBeenCalledTimes(2);
  expect(d.now.unsaved).toBe(false);
});

test("edits left unsaved in a closed document are there when it is opened again", async () => {
  const original = word("Hello", NOTE);
  const d = await open(original);
  d.edit("Mine");
  await act(async () => d.hook.unmount());
  const again = await open(original, { uri: d.uri });
  expect(textOf(new Uint8Array(again.now.opened?.bytes as ArrayBuffer))).toBe("Mine");
  expect(again.now.unsaved).toBe(true);
  await again.save();
  expect(xmlOf(again.write.mock.calls[0]?.[1] as Uint8Array)).toContain("footnoteReference");
});

test("edits the page did not come to save are there again after it ended (platform#1085)", async () => {
  const kept = new Map<string, StoredDraft & { at: number }>([
    ["\n\nresource://notes/x.docx", { at: 0 } as never],
  ]);
  setDraftDatabase({
    get: async (key) => kept.get(key),
    put: async (key, entry) => void kept.set(key, entry),
    delete: async (key) => void kept.delete(key),
    tidy: async (stale) => {
      for (const [key, { at }] of kept) if (stale(key, at)) kept.delete(key);
    },
  });
  try {
    const original = word("Hello", NOTE);
    const first = await open(original);
    // what nobody came back to in a month is gone
    await waitFor(() => expect(kept.size).toBe(0));
    first.edit("Hello there");
    await waitFor(() => expect(kept.size).toBe(1), { timeout: 4000 });
    copies.clear();
    // another page, which was told nothing by the first: who may only read now sees the file
    const reader = await open(original, { uri: first.uri, editable: false });
    expect(textOf(new Uint8Array(reader.now.opened?.bytes as ArrayBuffer))).toBe("Hello");
    expect(kept.size).toBe(1);
    const again = await open(original, { uri: first.uri });
    expect(textOf(new Uint8Array(again.now.opened?.bytes as ArrayBuffer))).toBe("Hello there");
    expect(again.now.unsaved).toBe(true);
    expect(again.now.question?.ask).toBe("restored");
    await again.save();
    expect(again.now.question).toBeUndefined();
    const saved = again.write.mock.calls[0]?.[1] as Uint8Array;
    expect(textOf(saved)).toBe("Hello there");
    expect(xmlOf(saved)).toContain("footnoteReference");
    await waitFor(() => expect(kept.size).toBe(0));
    // closed at once after typing, they are kept too
    again.edit("Hello once more");
    again.hook.unmount();
    await waitFor(() => expect(kept.size).toBe(1));
    // and may be given up, as Undo does not go back behind them
    const other = await open(original);
    other.edit("Junk");
    await waitFor(() => expect(kept.size).toBe(2), { timeout: 4000 });
    copies.clear(); // that page ended
    const after = await open(original, { uri: other.uri });
    expect(after.now.question).not.toHaveProperty("since");
    // the question says so when more would go
    act(() => after.now.onTyped());
    expect(after.now.question).toMatchObject({ ask: "restored", since: true });
    await act(async () => after.now.discard());
    expect(textOf(new Uint8Array(after.now.opened?.bytes as ArrayBuffer))).toBe("Hello");
    expect(after.now.question).toBeUndefined();
    await waitFor(() => expect(kept.size).toBe(1));
  } finally {
    setDraftDatabase(undefined);
  }
});

test("one document in two tabs has one text: what is typed goes along to the tab in front (platform#1105)", async () => {
  const original = word("Hello", NOTE);
  const text = (d: Awaited<ReturnType<typeof open>>) =>
    textOf(new Uint8Array(d.now.opened?.bytes as ArrayBuffer));
  const a = await open(original, { shown: true });
  const b = await open(original, { uri: a.uri, shown: false });
  a.edit("Hello there");
  // only one of them has edits
  await waitFor(() => expect(b.now.editable).toBe(false));
  expect(a.now.editable).toBe(true);
  // b comes in front of a
  a.show(false);
  b.show(true);
  await waitFor(() => expect(text(b)).toBe("Hello there"));
  await b.load();
  await waitFor(() => expect(b.now.unsaved).toBe(true));
  expect(b.now.editable).toBe(true);
  expect(b.now.question).toBeUndefined();
  await waitFor(() => expect(text(a)).toBe("Hello"));
  await a.load();
  expect(a.now).toMatchObject({ unsaved: false, editable: false });
  // both in sight: the other says where the edits are, and they go there when asked
  a.show(true);
  expect(b.now.unsaved).toBe(true);
  render(<Asked editing={a.now} t={t} />);
  expect(screen.getByText(LABELS["edit.elsewhere"])).toBeTruthy();
  b.edit("Hello there, both");
  fireEvent.click(screen.getByRole("button", { name: LABELS["edit.here"] }));
  await waitFor(() => expect(text(a)).toBe("Hello there, both"));
  await a.load();
  await waitFor(() => expect(a.now.unsaved).toBe(true));
  // saved there, either may be typed in, and nobody is asked whose text to keep
  await a.save();
  const saved = b.write.mock.calls[0]?.[1] as Uint8Array; // the page is the last one started
  expect(textOf(saved)).toBe("Hello there, both");
  expect(xmlOf(saved)).toContain("footnoteReference");
  b.file(saved);
  await b.load();
  await waitFor(() => expect(b.now.editable).toBe(true));
  expect([a.now.question, b.now.question]).toEqual([undefined, undefined]);
  // the tab with the edits is closed: they go on in the other
  a.edit("Once more");
  await waitFor(() => expect(b.now.editable).toBe(false));
  await act(async () => a.hook.unmount());
  await waitFor(() => expect(text(b)).toBe("Once more"));
});

test("edits go along from the Document Viewer to DOCX Editor and back, whole", async () => {
  const original = word("Hello", NOTE);
  const viewer = await open(original, { shown: true });
  let engine = { text: "" };
  const file = { uri: viewer.uri, name: "report.docx", bytes: viewer.bytes } as never;
  const other = (shown: boolean) => ({ shown, file });
  // an engine that leaves nothing out, and that is not compared with anything
  const docx = renderHook(
    ({ file, shown }: ReturnType<typeof other>) =>
      useSaving(
        {
          id: "docx-editor",
          model: engine,
          canUndo: false,
          edited: async () => buffer(word(engine.text, NOTE)),
        },
        file,
        t,
        shown,
      ),
    { initialProps: other(false) },
  );
  const given = () => new Uint8Array(docx.result.current.opened?.bytes as ArrayBuffer);
  viewer.edit("Hello there");
  await waitFor(() => expect(docx.result.current.editable).toBe(false));
  viewer.show(false);
  docx.rerender(other(true));
  // the viewer's engine leaves the note out of its file: it is there again before it is handed over
  await waitFor(() => expect(textOf(given())).toBe("Hello there"));
  expect(xmlOf(given())).toContain("footnoteReference");
  const read = docx.result.current.opened as Opened;
  await act(async () => {
    engine = { text: "Hello there" };
    docx.rerender(other(true));
    docx.result.current.onImported(read);
  });
  await waitFor(() => expect(docx.result.current).toMatchObject({ editable: true, unsaved: true }));
  engine = { ...engine, text: "Hello there, you" };
  docx.rerender(other(true));
  await viewer.load();
  docx.rerender(other(false));
  viewer.show(true);
  await waitFor(() =>
    expect(textOf(new Uint8Array(viewer.now.opened?.bytes as ArrayBuffer))).toBe(
      "Hello there, you",
    ),
  );
  await viewer.load();
  await waitFor(() => expect(viewer.now.unsaved).toBe(true));
  await viewer.save();
  const saved = viewer.write.mock.calls[0]?.[1] as Uint8Array;
  expect(textOf(saved)).toBe("Hello there, you");
  expect(xmlOf(saved)).toContain("footnoteReference");
});

/** DOCX Editor's tab of a document: a stand-in that writes the document as it is when asked. */
function docxTab(uri: string, bytes: ArrayBuffer, shown: boolean) {
  const engine = { at: { text: "" }, drawn: { text: "" } };
  const file = { uri, name: "report.docx", bytes } as never;
  let sight = shown;
  const view = renderHook(
    ({ shown }: { shown: boolean }) =>
      useSaving(
        {
          id: "docx-editor",
          model: engine.drawn,
          now: () => engine.at,
          canUndo: false,
          edited: async () => {
            const { text } = engine.at;
            return buffer(word(text));
          },
        },
        file,
        t,
        shown,
      ),
    { initialProps: { shown } },
  );
  const tab = {
    get now() {
      return view.result.current;
    },
    show(shown: boolean) {
      sight = shown;
      tab.draw();
    },
    edit(text: string) {
      engine.at = { text };
      tab.draw();
    },
    draw() {
      engine.drawn = engine.at;
      view.rerender({ shown: sight });
    },
    async load() {
      await waitFor(() => expect(tab.now.opened).toBeDefined());
      const opened = tab.now.opened as Opened;
      await act(async () => {
        tab.edit(textOf(new Uint8Array(opened.bytes)));
        tab.now.onImported(opened);
      });
    },
  };
  return tab;
}

test("what is typed while a save begins stays unsaved (DOCX Editor)", async () => {
  const d = await open(word("Hello"));
  d.hook.unmount();
  const tab = docxTab(d.uri, d.bytes, true);
  await tab.load();
  await waitFor(() => expect(tab.now.editable).toBe(true));
  tab.edit("Hello there");
  const saving = tab.now.save();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  // the engine has its document already: this is not in it
  tab.edit("Hello there, you");
  await act(() => saving);
  expect(textOf(d.write.mock.calls[0]?.[1] as Uint8Array)).toBe("Hello there");
  expect(tab.now.unsaved).toBe(true);
  await act(() => tab.now.save());
  expect(textOf(d.write.mock.calls[1]?.[1] as Uint8Array)).toBe("Hello there, you");
  expect(tab.now.unsaved).toBe(false);
});

test("what the Document Viewer's engine lost is told at the next save, in whatever tab", async () => {
  const kept = new Map<string, StoredDraft & { at: number }>();
  setDraftDatabase({
    get: async (key) => kept.get(key),
    put: async (key, entry) => void kept.set(key, entry),
    delete: async (key) => void kept.delete(key),
    tidy: async () => {},
  });
  // the engine joins its paragraphs: they can't be compared, and the note is gone
  const original = word("Hello", `${NOTE}</w:p><w:p><w:r><w:t>Two</w:t></w:r>`);
  const taken = async () => {
    const viewer = await open(original, { shown: true });
    const docx = docxTab(viewer.uri, viewer.bytes, false);
    viewer.edit("Hello there");
    await waitFor(() => expect(docx.now.question?.ask).toBe("elsewhere"));
    viewer.show(false);
    docx.show(true);
    await waitFor(() =>
      expect(textOf(new Uint8Array(docx.now.opened?.bytes as ArrayBuffer))).toBe("Hello there"),
    );
    await docx.load();
    await waitFor(() => expect(docx.now).toMatchObject({ editable: true, unsaved: true }));
    return { viewer, docx };
  };
  const lost = { ask: "lost", lost: ["note"] };
  try {
    // back in the viewer, whose engine loses nothing more
    const { viewer, docx } = await taken();
    docx.edit("Hello there, you");
    docx.show(false);
    viewer.show(true);
    await waitFor(() => expect(openedText(viewer)).toBe("Hello there, you"));
    await viewer.load();
    await waitFor(() => expect(viewer.now.unsaved).toBe(true));
    await viewer.save();
    expect(viewer.now.question).toMatchObject(lost);
    expect(viewer.write).not.toHaveBeenCalled();
    // told once
    await act(async () => (viewer.now.question as { go(): void }).go());
    await waitFor(() => expect(viewer.write).toHaveBeenCalledOnce());
    viewer.edit("Hello there, all");
    await viewer.save();
    expect(viewer.write).toHaveBeenCalledTimes(2);

    // or the page ends, and another has the edits again
    const before = await taken();
    before.docx.edit("Hello there, you");
    await waitFor(() => expect(kept.size).toBe(1), { timeout: 4000 });
    copies.clear();
    const after = docxTab(before.viewer.uri, before.viewer.bytes, true);
    await after.load();
    await waitFor(() => expect(after.now.unsaved).toBe(true));
    await act(() => after.now.save());
    expect(after.now.question).toMatchObject(lost);
  } finally {
    setDraftDatabase(undefined);
  }
});

/** One document in two tabs, `a` in front with unsaved edits. */
async function two() {
  const original = word("Hello");
  const a = await open(original, { shown: true });
  const b = await open(original, { uri: a.uri, shown: false });
  a.edit("Hello there");
  await waitFor(() => expect(b.now.editable).toBe(false));
  const front = async (to: typeof a, from: typeof a) => {
    from.show(false);
    to.show(true);
    await act(async () => {});
  };
  return { a, b, front };
}
const openedText = (d: Awaited<ReturnType<typeof open>>) =>
  textOf(new Uint8Array(d.now.opened?.bytes as ArrayBuffer));

test("edits are not lost when tabs are switched faster than the engine reads a file (platform#1105)", async () => {
  const { a, b, front } = await two();
  await front(b, a);
  await waitFor(() => expect(openedText(b)).toBe("Hello there"));
  const first = a.now.opened as Opened; // the saved file, which a's engine begins to read
  expect(textOf(new Uint8Array(first.bytes))).toBe("Hello");
  await front(a, b);
  await waitFor(() => expect(openedText(a)).toBe("Hello there"));
  // only now a's engine has read the saved file: that is not the edits
  await a.load(first);
  expect(a.now).toMatchObject({ unsaved: false, editable: false });
  await front(b, a);
  await waitFor(() => expect(openedText(b)).toBe("Hello there"));
  await b.load();
  await waitFor(() => expect(b.now).toMatchObject({ unsaved: true, editable: true }));
  await a.load();
  expect(a.now).toMatchObject({ unsaved: false, editable: false });
  await b.save();
  expect(textOf(b.write.mock.calls[0]?.[1] as Uint8Array)).toBe("Hello there");
});

test("edits the engine can't write stay in the tab that has them", async () => {
  const { a, b, front } = await two();
  a.writing.until = Promise.reject(new Error("refused"));
  a.writing.until.catch(() => {});
  const { opened } = a.now;
  await front(b, a);
  await waitFor(() => expect(a.now).toMatchObject({ unsaved: true, editable: true }));
  expect(a.now.opened).toBe(opened);
  expect(b.now).toMatchObject({ unsaved: false, editable: false, question: { ask: "elsewhere" } });
  expect(b.run.mock.calls.filter(([id]) => id === "system.workbench/notify")).toHaveLength(1);
  // once it can, they go along
  a.writing.until = undefined;
  render(<Asked editing={b.now} t={t} />);
  fireEvent.click(screen.getByRole("button", { name: LABELS["edit.here"] }));
  await waitFor(() => expect(openedText(b)).toBe("Hello there"));
});

test("a tab come back to before its edits were gone goes on with them", async () => {
  const { a, b, front } = await two();
  let written = () => {};
  a.writing.until = new Promise((done) => {
    written = done;
  });
  const { opened } = a.now;
  await front(b, a);
  // nothing is typed in either meanwhile
  expect([a.now.editable, b.now.editable]).toEqual([false, false]);
  await front(a, b);
  expect(a.now).toMatchObject({ unsaved: true, editable: true });
  a.edit("Hello there, again");
  await act(async () => written());
  expect(a.now.opened).toBe(opened);
  expect(a.text).toBe("Hello there, again");
  expect(a.now.unsaved).toBe(true);
  expect(openedText(b)).toBe("Hello");
  // and they go along the next time
  await front(b, a);
  await waitFor(() => expect(openedText(b)).toBe("Hello there, again"));
});

test("what a tab saved just before the switch is not taken for somebody else's change", async () => {
  const { a, b, front } = await two();
  await act(() => a.now.save());
  const saved = b.write.mock.calls[0]?.[1] as Uint8Array; // the page is the last one started
  a.edit("Hello there, more");
  await front(b, a);
  await waitFor(() => expect(openedText(b)).toBe("Hello there, more"));
  await b.load();
  await waitFor(() => expect(b.now.unsaved).toBe(true));
  expect(b.now.question).toBeUndefined();
  // the change comes back to both
  b.file(saved);
  a.file(saved);
  await act(async () => {});
  expect(b.now.question).toBeUndefined();
  // somebody else's is asked about, until it is taken back
  b.file(word("Theirs"));
  expect(b.now.question?.ask).toBe("conflict");
  b.file(saved);
  expect(b.now.question).toBeUndefined();
});

test("a tab has what another one saved at once, and no question about it (platform#1124)", async () => {
  const { a, b, front } = await two();
  await act(() => a.now.save());
  const saved = b.write.mock.calls[0]?.[1] as Uint8Array; // the page is the last one started
  await front(b, a);
  expect(openedText(b)).toBe("Hello there");
  await b.load();
  await waitFor(() => expect(b.now).toMatchObject({ editable: true, unsaved: false }));
  b.edit("Hello there, both");
  await b.save();
  const again = b.write.mock.calls[1]?.[1] as Uint8Array;
  expect(textOf(again)).toBe("Hello there, both");
  // nor when they go back to the first, after two saves the page has not heard of
  b.edit("Hello there, all");
  await front(a, b);
  await waitFor(() => expect(openedText(a)).toBe("Hello there, all"));
  await a.load();
  await waitFor(() => expect(a.now.unsaved).toBe(true));
  expect(a.now.question).toBeUndefined();
  // only now the changes come back
  for (const d of [a, b]) {
    d.file(saved);
    d.file(again);
  }
  await act(async () => {});
  expect([a.now.question?.ask, b.now.question?.ask]).toEqual([undefined, "elsewhere"]);
  await a.save();
  // an older version put back is news
  b.file(saved);
  await b.load();
  expect(openedText(b)).toBe("Hello there");
});

test("whoever closes a document with edits is told, not one that is only drawn anew", async () => {
  const said = (d: Awaited<ReturnType<typeof open>>) =>
    d.run.mock.calls.filter(([id]) => id === "system.workbench/notify").length;
  const wait = () => new Promise((done) => setTimeout(done, 2200));
  await wait(); // for what earlier documents have to say
  const original = word("Hello");
  const d = await open(original);
  d.edit("Mine");
  await act(async () => d.hook.unmount());
  const again = await open(original, { uri: d.uri });
  await waitFor(() => expect(again.now.unsaved).toBe(true));
  await act(wait);
  expect(said(d) + said(again)).toBe(0);
  await act(async () => again.hook.unmount());
  await act(wait);
  expect(said(again)).toBe(1);
}, 20_000);

test("edits of a document closed again before it is loaded are kept", async () => {
  const original = word("Hello");
  const d = await open(original);
  d.edit("Mine");
  await act(async () => d.hook.unmount());
  // opened, and closed before the engine has read it
  const loading = {
    editor: { model: {}, isImporting: false } as never,
    file: { uri: d.uri, name: "report.docx", bytes: buffer(original) } as never,
  };
  const brief = renderHook(() => useEditing(loading.editor, loading.file, t));
  await waitFor(() => expect(brief.result.current.opened).toBeDefined());
  await waitFor(() => expect(d.run.mock.calls.filter(([id]) => id === CanEdit.id)).toHaveLength(2));
  await act(async () => {});
  // nothing is typed in what will be replaced
  expect(brief.result.current.editable).toBe(false);
  expect(brief.result.current.unsaved).toBe(false);
  await act(async () => brief.unmount());
  const again = await open(original, { uri: d.uri });
  expect(textOf(new Uint8Array(again.now.opened?.bytes as ArrayBuffer))).toBe("Mine");
  expect(again.now.unsaved).toBe(true);
});

test("whoever may only read has no tools", async () => {
  const d = await open(word("Hello"), { editable: false });
  const editor = { availableParagraphStyles: [] as unknown } as DocxEditorController;
  const tools = renderHook(() => useEditingTools(editor, d.now, t, { link() {}, picture() {} }));
  expect(tools.result.current).toEqual([]);
  expect(d.now.unsaved).toBe(false);
});

/** The viewer of an editable document, drawn; answers the page's `run`. */
async function shownDocument(
  uri: string,
  getDocxBytes: () => Promise<ArrayBuffer>,
  write = vi.fn(async (_uri: string, _bytes: Uint8Array) => {}),
  model: object = {},
) {
  shown.editor = {
    model: { nodes: [], text: "Hello", ...model },
    isImporting: false,
    status: "",
    availableParagraphStyles: [],
    setDocumentTheme() {},
    getDocxBytes,
  };
  const run = vi.fn(async (id: string, _args?: object) =>
    id === CanEdit.id ? { editable: true } : { state: "ready", version: "kept", actions: [] },
  );
  start({ run, content: { read: async () => word("Hello"), write } } as never);
  const client = new ClientStub("test");
  const file = { uri, title: "shown.docx", rev: "1" };
  vi.spyOn(client, "model").mockImplementation((() => file) as never);
  render(
    <DocumentViewer
      {...({ client, surfaceId: uri, props: {}, node: {} } as unknown as ComponentProps)}
    />,
  );
  await screen.findByRole("textbox", { name: "text" });
  await waitFor(() => expect(run).toHaveBeenCalledWith(CanEdit.id, { uri }));
  await act(async () => {});
  return run;
}

test("Ctrl+S pressed in the engine's text field, right after typing, saves", async () => {
  const write = vi.fn(async (_uri: string, _bytes: Uint8Array) => {});
  await shownDocument("resource://notes/typed.docx", async () => buffer(word("Hello you")), write);
  const field = screen.getByRole("textbox", { name: "text" });
  fireEvent.input(field, { target: { value: "x" } });
  fireEvent.keyDown(field, { key: "s", ctrlKey: true });
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  expect(textOf(write.mock.calls[0]?.[1] as Uint8Array)).toBe("Hello you");
});

test("typing in a paragraph the engine does not let change says so, once a click (#1103)", async () => {
  const uri = "resource://notes/fixed.docx";
  const run = await shownDocument(uri, async () => buffer(word("Hello")));
  const pages = screen.getByTestId("pages");
  const said = () => run.mock.calls.filter(([id]) => id === "system.workbench/notify");
  fireEvent.keyDown(pages, { key: "a" });
  expect(said()).toHaveLength(0); // no paragraph was clicked
  fireEvent.click(screen.getByText("Around a picture"));
  fireEvent.keyDown(pages, { key: "c", ctrlKey: true });
  fireEvent.keyDown(pages, { key: "ArrowDown" });
  expect(said()).toHaveLength(0);
  fireEvent.keyDown(pages, { key: "a" });
  fireEvent.keyDown(pages, { key: "b" });
  expect(said()).toEqual([
    ["system.workbench/notify", { level: "info", message: LABELS["edit.fixedParagraph"] }],
  ]);
  fireEvent.click(screen.getByText("Around a picture"));
  fireEvent.click(screen.getByLabelText("text"));
  fireEvent.keyDown(screen.getByLabelText("text"), { key: "a" });
  expect(said()).toHaveLength(1);
});

test("the outline marks the entry gone to, until the reader goes elsewhere by any way", async () => {
  const heading = (text: string) => ({
    type: "paragraph",
    style: { headingLevel: 1 },
    children: [{ type: "text", text }],
  });
  shown.editor = {
    model: { nodes: ["One", "Two", "Three"].map(heading) },
    isImporting: false,
    status: "",
    availableParagraphStyles: [],
    setDocumentTheme() {},
  };
  const run = vi.fn(async (id: string) => (id === CanEdit.id ? { editable: false } : {}));
  start({ run, content: { read: async () => word("Hello"), write: vi.fn() } } as never);
  const client = new ClientStub("test");
  const model = { uri: "resource://notes/marks.docx", title: "marks.docx", rev: "1" };
  vi.spyOn(client, "model").mockImplementation((() => model) as never);
  Element.prototype.scrollTo = vi.fn() as never;
  Element.prototype.scrollBy = vi.fn() as never;
  render(
    <DocumentViewer
      {...({ client, surfaceId: "marks", props: {}, node: {} } as unknown as ComponentProps)}
    />,
  );
  await waitFor(() => expect(told.outline?.entries).toHaveLength(3));
  const [one, , three] = told.outline?.entries ?? [];
  act(() => told.outline?.go(three?.id ?? ""));
  expect(told.outline?.active).toBe(three?.id);
  act(() => told.tools.find((tool) => tool.id === "next-page")?.run?.());
  expect(told.outline?.active).toBe(one?.id);
  act(() => told.outline?.go(three?.id ?? ""));
  act(() => told.goTo?.({ section: "One" }));
  expect(told.outline?.active).toBe(one?.id);
});

test("what was found is marked in a table no paragraph is before, and goes by the page number", async () => {
  const marks = new Map<string, Set<Range>>();
  vi.stubGlobal("CSS", { ...globalThis.CSS, highlights: marks });
  vi.stubGlobal("Highlight", Set);
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Element.prototype.scrollTo = vi.fn() as never;
  Element.prototype.scrollBy = vi.fn() as never;
  const paragraph = (text: string, style = {}) => ({
    type: "paragraph",
    style,
    children: [{ type: "text", text }],
  });
  const table = { type: "table", rows: [{ cells: [{ nodes: [paragraph("The lamp")] }] }] };
  const nodes = [table, paragraph("After a lamp"), paragraph("More", { headingLevel: 1 })];
  await shownDocument("resource://notes/table.docx", async () => buffer(word("Hello")), undefined, {
    nodes,
  });
  const drawn = document.createElement("div");
  drawn.innerHTML = `<div data-docx-table-index="0"><table><tbody><tr data-docx-table-index="0" data-docx-row-index="0"><td>The lamp</td></tr></tbody></table></div>
    <p data-docx-paragraph-node-index="1">After a lamp</p>
    <p data-docx-paragraph-node-index="2">More lamps</p>`;
  screen.getByTestId("pages").append(drawn);
  const marked = (name: string) => [...(marks.get(name) ?? [])].map(String);
  act(() => told.goTo?.({ section: "", found: { pattern: "lamp", near: "The lamp" } }));
  await waitFor(() => expect(marked("sw-found-nearest")).toEqual(["lamp"]));
  expect(marked("sw-found")).toEqual(["lamp"]);
  const [nearest] = marks.get("sw-found-nearest") ?? [];
  expect(nearest?.startContainer.parentElement?.tagName).toBe("TD");
  // the page number is gone to beside the document
  act(() => told.tools.find((tool) => tool.id === "next-page")?.run?.());
  expect([...marked("sw-found-nearest"), ...marked("sw-found")]).toEqual([]);
  vi.unstubAllGlobals();
});
