// @vitest-environment jsdom
// The code editor with language servers (src/language-server.ts): one that nobody here wrote, the
// Language Server Protocol's reference implementation (vscode-languageserver) with VS Code's JSON
// service, which keeps the open file and takes its changes one by one; and one made of a function
// (`commandTransport`). What a server says in Markdown is cleaned.

import { currentCompletions, startCompletion } from "@codemirror/autocomplete";
import { redo, undo } from "@codemirror/commands";
import { forEachDiagnostic } from "@codemirror/lint";
import type { EditorView } from "@codemirror/view";
import { expect, test, vi } from "vitest";
import { getLanguageService } from "vscode-json-languageservice";
import {
  AbstractMessageReader,
  AbstractMessageWriter,
  createConnection,
  type DataCallback,
  type Message,
  TextDocumentSyncKind,
  TextDocuments,
} from "vscode-languageserver/node.js";
import { TextDocument } from "vscode-languageserver-textdocument";
import { createCodeEditor, languageOf } from "../src/code-editor.js";
import {
  cleanHTML,
  commandTransport,
  type LanguageServerOptions,
  languageServer,
  type ServerRequest,
  type Transport,
} from "../src/language-server.js";

const URI = "resource://notes/settings.json";
const OTHER = "resource://notes/other.json";

// jsdom measures nothing: CodeMirror's layout reads get empty rectangles
Range.prototype.getClientRects = () =>
  Object.assign([], { item: () => null }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

/** VS Code's JSON language server, at the other end of a wire of texts. */
function jsonServer(): { transport: Transport; changes: () => number } {
  const toPage = new Set<(message: string) => void>();
  let toServer: DataCallback = () => undefined;
  let ranged = 0;
  class Reader extends AbstractMessageReader {
    listen(callback: DataCallback) {
      toServer = callback;
      return { dispose: () => undefined };
    }
  }
  class Writer extends AbstractMessageWriter {
    async write(message: Message) {
      for (const handler of toPage) handler(JSON.stringify(message));
    }
    end() {}
  }
  const connection = createConnection(new Reader(), new Writer());
  const documents = new TextDocuments(TextDocument);
  const service = getLanguageService({});
  service.configure({
    validate: true,
    schemas: [
      {
        uri: "inmemory://settings",
        fileMatch: ["*settings.json"],
        schema: {
          type: "object",
          properties: { volume: { type: "number", description: "How loud" } },
        },
      },
    ],
  });
  const textOf = (uri: string) => documents.get(uri) as TextDocument;
  const parsed = (uri: string) => service.parseJSONDocument(textOf(uri));
  connection.onInitialize(() => ({
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: { triggerCharacters: ['"'] },
      documentFormattingProvider: true,
      definitionProvider: true,
      renameProvider: true,
    },
  }));
  connection.onCompletion(({ textDocument: { uri }, position }) =>
    service.doComplete(textOf(uri), position, parsed(uri)),
  );
  connection.onDocumentFormatting(({ textDocument: { uri }, options }) =>
    service.format(textOf(uri), undefined as never, options),
  );
  const start = { line: 6, character: 0 };
  connection.onDefinition(() => ({ uri: OTHER, range: { start, end: start } }));
  connection.onRenameRequest(({ textDocument: { uri }, newName, position }) => ({
    changes: { [uri]: [{ range: { start: position, end: position }, newText: newName }] },
  }));
  documents.onDidChangeContent(async ({ document }) => {
    const { uri, version } = document;
    const diagnostics = await service.doValidation(document, parsed(uri));
    // (its types are of a later minor version of the protocol's)
    connection.sendDiagnostics({ uri, version, diagnostics: diagnostics as never });
  });
  documents.listen(connection);
  connection.listen();
  return {
    changes: () => ranged,
    transport: {
      send: (message) => {
        const value = JSON.parse(message);
        if (value.params?.contentChanges?.[0]?.range) ranged++;
        queueMicrotask(() => toServer(value));
      },
      subscribe: (handler) => void toPage.add(handler),
      unsubscribe: (handler) => void toPage.delete(handler),
    },
  };
}

function editorWith(text: string, transport: Transport, more: Partial<LanguageServerOptions> = {}) {
  const server = languageServer({ uri: URI, languageId: "json", transport, ...more });
  const parent = document.createElement("div");
  document.body.append(parent);
  const editor = createCodeEditor(
    parent,
    text,
    languageOf(URI),
    { onChange: () => undefined },
    { extensions: server.extensions, acts: server.acts, status: server.status },
  );
  return {
    view: editor.view,
    server,
    act: (id: string) => server.acts.find((a) => a.id === id)?.run(editor.view),
    dispose: () => {
      editor.dispose();
      server.dispose();
    },
  };
}

const problems = (view: EditorView) => {
  const found: { from: number; message: string; source?: string | undefined }[] = [];
  forEachDiagnostic(view.state, ({ message, source }, from) =>
    found.push({ from, message, source }),
  );
  return found;
};

test("a standard language server: problems, completions, formatting and definitions", async () => {
  const { transport, changes } = jsonServer();
  const open = vi.fn();
  // long enough that the client sends changes, not the text
  const text = `{\n  "note": "${"x".repeat(1100)}",\n  "volume": "loud"\n}`;
  const { view, server, act, dispose } = editorWith(text, transport, { open });
  await vi.waitFor(() => expect(problems(view)).toHaveLength(1));
  expect(problems(view)[0]?.from).toBe(text.indexOf('"loud"'));
  expect(server.status(view)).toMatchObject([{ id: "problems", label: "1" }]);

  const at = text.indexOf('"loud"');
  view.dispatch({ changes: { from: at, to: at + 6, insert: "7" }, userEvent: "input.type" });
  await vi.waitFor(() => expect(problems(view)).toEqual([]), 3000);
  expect(changes()).toBe(1);

  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "{vol}" } });
  view.dispatch({ selection: { anchor: 4 } });
  startCompletion(view);
  await vi.waitFor(() =>
    expect(currentCompletions(view.state).map((c) => c.displayLabel)).toEqual(["volume"]),
  );

  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '{"volume":1}' } });
  act("format");
  await vi.waitFor(() => expect(view.state.doc.toString()).toBe('{\n    "volume": 1\n}'));
  act("definition");
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith(OTHER, { place: { startLine: 7 } }));
  dispose();
});

type RenameAsk = { text: string; offset: number; name: string };
const newName = (view: EditorView, name: string) => {
  const form = view.dom.querySelector("form") as HTMLFormElement;
  (form.elements.namedItem("name") as HTMLInputElement).value = name;
  form.dispatchEvent(new Event("submit", { cancelable: true }));
};

test("a new name: the server's changes of this file; none when other files have it too", async () => {
  const { transport } = jsonServer();
  const { view, act, dispose } = editorWith("volume", transport);
  act("rename");
  newName(view, "loud-");
  await vi.waitFor(() => expect(view.state.doc.toString()).toBe("loud-volume"));
  dispose();

  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  const edits = [{ range, newText: "b" }];
  const both = commandTransport({ renameProvider: true }, async () => ({
    changes: { [URI]: edits, [OTHER]: edits },
  }));
  const shared = editorWith("a", both);
  shared.act("rename");
  newName(shared.view, "b");
  await vi.waitFor(() => expect(shared.view.dom.textContent).toContain("Other files use"));
  expect(shared.view.state.doc.toString()).toBe("a");
  shared.dispose();
});

test("a name given in every file: Undo and Redo take the others along, and a refusal goes", async () => {
  const { transport } = jsonServer();
  const rename = vi.fn(async ({ text, offset, name }: RenameAsk) => {
    if (!/^\w+$/.test(name)) throw new Error(`${name} is not a name`);
    const old = /^\w+/.exec(text.slice(offset))?.[0] ?? "";
    return [{ from: offset, to: offset + old.length, text: name }];
  });
  const { view, act, dispose } = editorWith("greet()", transport, { rename });
  act("rename");
  newName(view, "say hello");
  await vi.waitFor(() => expect(view.dom.textContent).toContain("is not a name"));
  act("rename");
  newName(view, "welcome");
  await vi.waitFor(() => expect(view.state.doc.toString()).toBe("welcome()"));
  expect(view.dom.textContent).not.toContain("is not a name");
  view.dispatch({ changes: { from: 9, insert: ";" }, userEvent: "input.type" });
  rename.mockClear();

  undo(view);
  expect(rename).not.toHaveBeenCalled(); // what was typed since, alone
  undo(view);
  expect(view.state.doc.toString()).toBe("greet()");
  await vi.waitFor(() =>
    expect(rename.mock.calls).toEqual([[{ text: "welcome()", offset: 0, name: "greet" }]]),
  );
  redo(view);
  expect(view.state.doc.toString()).toBe("welcome()");
  await vi.waitFor(() =>
    expect(rename.mock.lastCall).toEqual([{ text: "greet()", offset: 0, name: "welcome" }]),
  );

  // Redo right after Undo waits for the other files that Undo writes
  let written = () => {};
  rename.mockClear();
  rename.mockImplementationOnce(async () => {
    await new Promise<void>((done) => {
      written = done;
    });
    return [];
  });
  undo(view);
  redo(view);
  await new Promise((done) => setTimeout(done, 20));
  expect(rename).toHaveBeenCalledTimes(1);
  written();
  await vi.waitFor(() => expect(rename).toHaveBeenCalledTimes(2));
  dispose();
});

test("a server made of a command: each request brings the text; only what it can do is asked", async () => {
  const asked: ServerRequest[] = [];
  const range = { start: { line: 5, character: 0 }, end: { line: 9, character: 9 } };
  const transport = commandTransport({ definitionProvider: true }, async (request) => {
    asked.push(request);
    if (request.method !== "textDocument/diagnostic") throw new Error("503");
    // past the text's end: kept inside it
    return { items: [{ range, message: "There", source: "x", code: 7, severity: 2 }] };
  });
  const { view, act, dispose } = editorWith("one", transport);
  await vi.waitFor(() =>
    expect(problems(view)).toEqual([{ from: 3, message: "There", source: "x(7)" }]),
  );
  view.dispatch({ changes: { from: 3, insert: " two" } });
  act("format");
  act("references");
  act("definition");
  await vi.waitFor(
    () =>
      expect(new Set(asked.map(({ text, method }) => `${method} ${text}`))).toEqual(
        new Set([
          "textDocument/diagnostic one",
          "textDocument/diagnostic one two",
          "textDocument/definition one two",
        ]),
      ),
    { timeout: 3000 },
  );
  const before = asked.length;
  dispose();
  await new Promise((go) => setTimeout(go, 30));
  expect(asked.length).toBe(before);
});

test("what a server says keeps its text and looks, and nothing that loads, links or runs", () => {
  const said =
    '<p>Hi <strong>you</strong> <img src=x onerror="alert(1)"><a href="javascript:x">there</a></p>' +
    '<pre><code class="language-ts fixed" onclick="x()"><i class="k"></i><span class="ͼb z-50">a' +
    '</span></code></pre><span class="fixed inset-0 z-50">Sign in again</span><script>x()</script><style>p{}</style>' +
    '<svg><use href="#a"></use></svg><iframe src="//x"></iframe>';
  expect(cleanHTML(said)).toBe(
    '<p>Hi <strong>you</strong> there</p><pre><code class="language-ts"><span class="ͼb">a' +
      "</span></code></pre><span>Sign in again</span>",
  );
});

test("help with a call comes though more is typed before the server answers", async () => {
  let release = () => {};
  const slow = new Promise<void>((done) => {
    release = done;
  });
  const label = "sum(a: number, b: number)";
  const transport = commandTransport(
    { signatureHelpProvider: { triggerCharacters: ["(", ","] } },
    async ({ method }) => {
      if (method !== "textDocument/signatureHelp") return null;
      await slow;
      return { signatures: [{ label, parameters: [{ label: [4, 13] }] }], activeParameter: 0 };
    },
  );
  const { view, dispose } = editorWith("sum", transport);
  await new Promise((done) => setTimeout(done, 20));
  for (const c of "(12") {
    const at = view.state.doc.length;
    view.dispatch({
      changes: { from: at, insert: c },
      selection: { anchor: at + 1 },
      userEvent: "input.type",
    });
  }
  release();
  await vi.waitFor(() =>
    expect(view.dom.querySelector(".cm-lsp-signature-tooltip")?.textContent).toContain(label),
  );
  dispose();
});

/** Types `text` at the end, a character at a time, `pause` ms after each. */
async function type(view: EditorView, text: string, pause: number) {
  for (const c of text) {
    const at = view.state.doc.length;
    view.dispatch({
      changes: { from: at, insert: c },
      selection: { anchor: at + 1 },
      userEvent: "input.type",
    });
    await new Promise((done) => setTimeout(done, pause));
  }
}

test("while one types, completions are asked for and problems are not, until the typing stops", async () => {
  const asked: string[] = [];
  const transport = commandTransport(
    { completionProvider: { triggerCharacters: ["$", "1"] } },
    async ({ method, text }) => {
      asked.push(`${method.split("/")[1]} ${text}`);
      if (method === "textDocument/diagnostic") return null;
      const items = ["use1$", "used"].filter((label) => label.startsWith(text));
      return { isIncomplete: true, items: items.map((label) => ({ label })) };
    },
  );
  const { view, dispose } = editorWith("", transport);
  await vi.waitFor(() => expect(asked).toEqual(["diagnostic "]));
  await type(view, "use1$", 150);
  expect(currentCompletions(view.state).map((c) => c.label)).toEqual(["use1$"]);
  expect(asked.filter((a) => a.startsWith("diagnostic"))).toEqual(["diagnostic "]);
  await vi.waitFor(() => expect(asked.at(-1)).toBe("diagnostic use1$"), { timeout: 3000 });
  // an editor closed before then asks no more
  await type(view, "x", 0);
  dispose();
  const before = asked.filter((a) => a.startsWith("diagnostic")).length;
  await new Promise((done) => setTimeout(done, 700));
  expect(asked.filter((a) => a.startsWith("diagnostic")).length).toBe(before);
});

test("a file to check again while it is being checked is checked once more", async () => {
  const uri = "resource://w/a.ts";
  const answers: ((items: unknown[]) => void)[] = [];
  const ask = vi.fn(
    () => new Promise((done) => answers.push((items) => done({ items }))) as Promise<unknown>,
  );
  const server = commandTransport({}, ask);
  const told: unknown[] = [];
  server.subscribe((message) => told.push(JSON.parse(message).params?.diagnostics));
  server.send(
    JSON.stringify({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, text: "a", version: 1 } },
    }),
  );
  server.recheck(uri); // another file was mended
  await new Promise((done) => setTimeout(done, 800));
  expect(ask).toHaveBeenCalledTimes(1);
  answers[0]?.(["red"]);
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2), { timeout: 3000 });
  answers[1]?.([]);
  await vi.waitFor(() => expect(told).toEqual([["red"], []]));
});
