// Language servers in the code editor (./code-editor.ts): completions as one types, problems
// underlined, the type under the pointer, help with a call's parameters, definitions, references, a
// new name and formatting, from any server that speaks the Language Server Protocol. CodeMirror's own
// client (@codemirror/lsp-client) speaks it; this module puts its answers in the page: another file
// opens in a tab, a list is the page's to show, what the editor does is in its menus.
//
// A server is a `Transport`: something messages are sent to and come from. `commandTransport` makes
// one of a fragment's command that answers one request about one text, and keeps nothing between two:
// the texts being edited stay in the page, so nothing is lost when the runtime sleeps. A server that
// keeps the open files itself (behind a WebSocket, a worker's port) is a `Transport` of its own.

import { isolateHistory } from "@codemirror/commands";
import {
  type Diagnostic,
  diagnosticCount,
  forEachDiagnostic,
  nextDiagnostic,
  previousDiagnostic,
  setDiagnostics,
} from "@codemirror/lint";
import {
  hoverTooltips,
  LSPClient,
  LSPPlugin,
  serverCompletion,
  serverDiagnostics,
  showSignatureHelp,
  signatureHelp,
  type Transport,
} from "@codemirror/lsp-client";
import type { Extension, Text } from "@codemirror/state";
import { EditorView, keymap, showDialog } from "@codemirror/view";
import type { DocumentPlace, EditorTool } from "@statewalker/core.sdk/client";
import DOMPurify from "dompurify";
import type * as lsp from "vscode-languageserver-types";
import type { EditorAct } from "./code-editor.js";

export type { Transport } from "@codemirror/lsp-client";

/** What a server can do, by the protocol's names: `{ hoverProvider: true }`. */
export type ServerCapabilities = Record<string, unknown>;

type PublishedDiagnostics = { uri: string; version?: number; diagnostics: lsp.Diagnostic[] };

/** A change of a text: what is between two offsets becomes `text`. */
export interface TextChange {
  from: number;
  to: number;
  text: string;
}

/** A place of a file a server names. */
export interface ServerPlace {
  uri: string;
  /** Its 1-based line. */
  line: number;
  /** The line's text, when the server says it (`text` beside the location's range) or the editor
   * holds the file. */
  text?: string;
  /** Goes there. */
  go(): void;
}

export interface LanguageServerOptions {
  /** The file being edited, as the server is told of it. */
  uri: string;
  /** The protocol's name of its language ("typescript", "json"). */
  languageId: string;
  /** The server. Its own: one is not shared by two editors. */
  transport: Transport;
  /** Opens another file at a place. */
  open?(uri: string, options: { place: DocumentPlace }): unknown;
  /** Shows the places that name a symbol, to go to one. */
  references?(places: ServerPlace[]): void;
  /** Gives the symbol at `offset` another name in every file, and answers with the changes of this
   * one; without it, the server is asked, and a name other files use too is left as it is. */
  rename?(ask: { text: string; offset: number; name: string }): Promise<readonly TextChange[]>;
  /** What is asked for a new name, in the interface language. */
  newName?(): string | undefined;
  /** What its button says. */
  renameLabel?(): string | undefined;
}

/** A name at a place of a text. */
interface Name {
  doc: Text;
  offset: number;
  name: string;
}

export interface LanguageServer {
  /** For the editor's `extensions`. */
  extensions: Extension[];
  /** For its `acts`. */
  acts: EditorAct[];
  /** For its `status`: the file's problems, counted; a click goes to the next one. */
  status(view: EditorView): EditorTool[];
  /** Leaves the server; after the editor is gone. */
  dispose(): void;
}

/** How long a server has for an answer, in ms. */
const TIMEOUT = 15_000;
/** How long typing stops before help with a call is asked for again, in ms. */
const PAUSE = 200;
/** How long typing stops before `commandTransport` asks for the problems of a text, in ms: a server
 * that answers one question at a time then has the completions first. */
const CHECK_AFTER = 600;

/** The classes of code in its colours: the language, and what CodeMirror's highlighter makes. */
const CODE_CLASS = /^(?:ͼ\w+|language-[\w-]+)$/;

let purify: typeof DOMPurify | undefined;
/** DOMPurify, in an instance of its own, which keeps no class but those: by the page's others a text
 * could cover the page. */
const purifier = () => {
  if (purify) return purify;
  const made = DOMPurify(window);
  made.addHook("uponSanitizeAttribute", (_node, data) => {
    if (data.attrName !== "class") return;
    data.attrValue = data.attrValue
      .split(/\s+/)
      .filter((name) => CODE_CLASS.test(name))
      .join(" ");
    data.keepAttr = data.attrValue !== "";
  });
  purify = made;
  return made;
};

/** What a server says is Markdown, HTML in it included, and may quote a package's comments: text and
 * its looks are kept, nothing that loads, links or runs, nor a class of the page. */
export const cleanHTML = (html: string): string =>
  purifier().sanitize(html, {
    ALLOWED_TAGS: [
      ..."p br hr pre code span em strong del ul ol li blockquote h1 h2 h3 h4 h5 h6".split(" "),
      ..."table thead tbody tr th td".split(" "),
    ],
    ALLOWED_ATTR: ["class"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });

const SEVERITIES = ["error", "warning", "info", "hint"] as const;

/** An offset, kept inside the text. */
const offsetIn = (doc: Text, { line, character }: lsp.Position): number => {
  if (line >= doc.lines) return doc.length;
  const { from, to } = doc.line(Math.max(0, line) + 1);
  return Math.min(from + Math.max(0, character), to);
};

const messageOf = (e: unknown) => String((e as { message?: unknown })?.message ?? e);

/** What is said over each editor's text, to take it away. */
const said = new WeakMap<EditorView, () => void>();
const unsay = (view: EditorView) => {
  said.get(view)?.();
  said.delete(view);
};
/** Says `text` over the editor's text until it is closed, or what it was about is asked again. */
const say = (view: EditorView, text: string) => {
  unsay(view);
  const { close } = showDialog(view, {
    content: () => Object.assign(document.createElement("p"), { textContent: text }),
  });
  said.set(view, () => view.dispatch({ effects: close }));
};

/** Moves the cursor to `offset`. */
const goTo = (view: EditorView, offset: number) => {
  const at = Math.min(offset, view.state.doc.length);
  view.dispatch({
    selection: { anchor: at },
    effects: EditorView.scrollIntoView(at, { y: "center" }),
  });
  view.focus();
};

/** Makes `changes` in the editor as one change, which Undo takes back; none if its text has moved on
 * from `doc`. */
const make = (view: EditorView, doc: Text, changes: readonly TextChange[]) => {
  if (!changes.length || !view.state.doc.eq(doc)) return undefined;
  const made = view.state.update({
    changes: changes.map(({ from, to, text }) => ({ from, to, insert: text })),
    userEvent: "input.edit",
    // by itself: Undo takes back this and nothing typed beside it
    annotations: isolateHistory.of("full"),
  });
  view.dispatch(made);
  return made;
};

const theme = EditorView.theme({
  ".cm-lsp-documentation, .cm-lsp-signature-tooltip": {
    maxWidth: "36rem",
    maxHeight: "20rem",
    overflow: "auto",
    padding: "6px 8px",
    fontSize: "12px",
  },
  ".cm-lsp-documentation pre": { whiteSpace: "pre-wrap" },
});

/** `signatureHelp` lets go of its question when more is typed before the answer, so a call written fast
 * has no help. This asks once more, when the typing pauses. */
const helpOnPause = (client: LSPClient): Extension => {
  let waiting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return EditorView.updateListener.of((update) => {
    if (!update.docChanged || !update.transactions.some((tr) => tr.isUserEvent("input.type")))
      return;
    let typed = "";
    update.changes.iterChanges((_a, _b, _c, _d, text) => {
      typed += text.toString();
    });
    clearTimeout(timer);
    const { triggerCharacters = [] } = ((client.serverCapabilities as ServerCapabilities | null)
      ?.signatureHelpProvider ?? {}) as { triggerCharacters?: string[] };
    if (triggerCharacters.some((c) => typed.includes(c))) waiting = true;
    else if (/[);\n]/.test(typed)) waiting = false;
    else if (waiting)
      timer = setTimeout(() => {
        waiting = false;
        const { view } = update;
        if (view.dom.isConnected && !view.dom.querySelector(".cm-lsp-signature-tooltip"))
          showSignatureHelp(view);
      }, PAUSE);
  });
};

/** The language server of one editor: what `createCodeEditor` takes to work with it. */
export function languageServer(options: LanguageServerOptions): LanguageServer {
  const { uri, languageId, transport, open } = options;
  const client = new LSPClient({
    timeout: TIMEOUT,
    sanitizeHTML: cleanHTML,
    extensions: [
      serverCompletion({ override: true }),
      hoverTooltips({ hoverTime: 400 }),
      signatureHelp(),
      serverDiagnostics(),
    ],
    notificationHandlers: {
      // as `serverDiagnostics`, with where a problem comes from and its code
      "textDocument/publishDiagnostics": (client, params: PublishedDiagnostics) => {
        const file = client.workspace.getFile(params.uri);
        const view = file?.getView();
        const plugin = view && LSPPlugin.get(view);
        // one of a text that has moved on: the server is told of the new one, and says again
        if (!view || !plugin || (params.version ?? file?.version) !== file?.version) return true;
        const at = (p: lsp.Position) =>
          plugin.unsyncedChanges.mapPos(offsetIn(plugin.syncedDoc, p));
        const found = params.diagnostics.map(({ range, severity, source, code, message }) => {
          const from = at(range.start);
          const named = source && code !== undefined ? `${source}(${code})` : source;
          return {
            from,
            to: Math.max(from, at(range.end)),
            severity: SEVERITIES[(severity ?? 1) - 1] ?? "error",
            message: typeof message === "string" ? message : message.value,
            ...(named ? { source: named } : {}),
          } satisfies Diagnostic;
        });
        view.dispatch(setDiagnostics(view.state, found));
        return true;
      },
    },
  });
  client.connect(transport);
  // a server that does not answer leaves an editor without its help
  client.initializing.catch(() => undefined);

  /** What the server answers about the editor's text, nothing when it can't. */
  const request = async <T>(can: string, method: string, params: object) => {
    client.sync();
    try {
      await client.initializing;
      if (!(client.serverCapabilities as ServerCapabilities | null)?.[can]) return undefined;
      return await client.request<object, T | null>(method, {
        textDocument: { uri },
        ...params,
      });
    } catch {
      return undefined;
    }
  };
  const positionOf = (doc: Text, offset: number): lsp.Position => {
    const line = doc.lineAt(offset);
    return { line: line.number - 1, character: offset - line.from };
  };

  const goToPlace = (view: EditorView, at: string, range: lsp.Range) => {
    if (at === uri) goTo(view, offsetIn(view.state.doc, range.start));
    else open?.(at, { place: { startLine: range.start.line + 1 } });
  };

  const definition = async (view: EditorView, offset: number) => {
    const found = await request<lsp.Definition | lsp.LocationLink[]>(
      "definitionProvider",
      "textDocument/definition",
      { position: positionOf(view.state.doc, offset) },
    );
    const [first] = Array.isArray(found) ? found : found ? [found] : [];
    if (!first) return;
    if ("targetUri" in first) goToPlace(view, first.targetUri, first.targetSelectionRange);
    else goToPlace(view, first.uri, first.range);
  };

  const references = async (view: EditorView) => {
    const { doc, selection } = view.state;
    const found = await request<(lsp.Location & { text?: string })[]>(
      "referencesProvider",
      "textDocument/references",
      { position: positionOf(doc, selection.main.head), context: { includeDeclaration: true } },
    );
    options.references?.(
      (found ?? []).map(({ uri: at, range, text }) => {
        const line = range.start.line + 1;
        const said = text ?? (at === uri && line <= doc.lines ? doc.line(line).text.trim() : "");
        return {
          uri: at,
          line,
          ...(said ? { text: said } : {}),
          go: () => goToPlace(view, at, range),
        };
      }),
    );
  };

  const changesOf = (doc: Text, edits: readonly lsp.TextEdit[]): TextChange[] =>
    edits.map(({ range, newText }) => ({
      from: offsetIn(doc, range.start),
      to: offsetIn(doc, range.end),
      text: newText,
    }));

  /** The server's changes for a new name, when they are all of this file. */
  const renamed = async (doc: Text, offset: number, newName: string) => {
    const edit = await request<lsp.WorkspaceEdit>("renameProvider", "textDocument/rename", {
      position: positionOf(doc, offset),
      newName,
    });
    const files = [
      ...Object.entries(edit?.changes ?? {}).map(([at, edits]) => ({ at, edits })),
      ...(edit?.documentChanges ?? []).map((c) =>
        "edits" in c
          ? { at: c.textDocument.uri, edits: c.edits.filter((e) => "newText" in e) }
          : { at: "", edits: [] },
      ),
    ];
    if (files.some(({ at }) => at !== uri)) throw new Error("Other files use this name too");
    return files.flatMap(({ edits }) => changesOf(doc, edits));
  };

  let last: Promise<unknown> = Promise.resolve();
  /** `options.rename`, one at a time: a name is looked for in the other files as they are kept, so
   * one starts once the one before has written them. */
  const renameInTurn = (ask: Parameters<NonNullable<typeof options.rename>>[0]) => {
    const own = last.then(() => options.rename?.(ask) ?? []);
    last = own.catch(() => {});
    return own;
  };
  /** The names given here in every file, as the text was before and after: Undo and Redo of one take
   * the other files along. */
  const given: { before: Name; after: Name }[] = [];
  const renamedAgain = EditorView.updateListener.of(({ view, transactions }) => {
    for (const tr of transactions) {
      const undone = tr.isUserEvent("undo");
      if (!undone && !tr.isUserEvent("redo")) continue;
      const { startState, newDoc } = tr;
      for (const { before, after } of given) {
        const [had, has] = undone ? [after, before] : [before, after];
        if (!startState.doc.eq(had.doc) || !newDoc.eq(has.doc)) continue;
        // (this file has the name already: the answer's changes of it are not needed)
        renameInTurn({ text: had.doc.toString(), offset: had.offset, name: has.name }).catch((e) =>
          say(view, messageOf(e)),
        );
        break;
      }
    }
  });

  /** Asks for the new name over the text, with the name it has. */
  const rename = (view: EditorView) => {
    unsay(view);
    const word = view.state.wordAt(view.state.selection.main.head);
    if (!word) return;
    const { result } = showDialog(view, {
      label: options.newName?.() || "New name",
      input: { value: view.state.sliceDoc(word.from, word.to), name: "name", required: "" },
      focus: true,
      submitLabel: options.renameLabel?.() || "Rename",
    });
    void result.then(async (form) => {
      view.focus();
      const name = (form?.elements.namedItem("name") as HTMLInputElement | null)?.value.trim();
      const { doc } = view.state;
      if (!name || name === doc.sliceString(word.from, word.to)) return;
      try {
        const changes = options.rename
          ? await renameInTurn({ text: doc.toString(), offset: word.from, name })
          : await renamed(doc, word.from, name);
        const made = make(view, doc, changes);
        if (made && options.rename) {
          const offset = made.changes.mapPos(word.from, -1);
          given.push({
            before: { doc, offset: word.from, name: doc.sliceString(word.from, word.to) },
            after: { doc: made.newDoc, offset, name },
          });
        }
      } catch (e) {
        say(view, messageOf(e));
      }
    });
  };

  const format = async (view: EditorView) => {
    const { doc, tabSize } = view.state;
    const edits = await request<lsp.TextEdit[]>(
      "documentFormattingProvider",
      "textDocument/formatting",
      { options: { tabSize, insertSpaces: !/^\t/m.test(doc.toString()) } },
    );
    make(view, doc, changesOf(doc, edits ?? []));
  };

  const cursor = (view: EditorView) => view.state.selection.main.head;
  return {
    extensions: [
      client.plugin(uri, languageId),
      helpOnPause(client),
      theme,
      renamedAgain,
      keymap.of([{ key: "Shift-F8", run: previousDiagnostic }]),
      EditorView.domEventHandlers({
        mousedown: (event, view) => {
          if (!(event.metaKey || event.ctrlKey)) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos === null) return false;
          event.preventDefault();
          void definition(view, pos);
          return true;
        },
      }),
    ],
    acts: [
      {
        id: "definition",
        label: ["tools.definition", "Go to Definition"],
        icon: "corner-down-right",
        group: "find",
        menu: "edit",
        key: "F12",
        context: true,
        run: (view) => void definition(view, cursor(view)),
      },
      {
        id: "references",
        label: ["tools.references", "Find References"],
        group: "find",
        menu: "edit",
        key: "Shift+F12",
        context: true,
        run: (view) => void references(view),
      },
      {
        id: "next-problem",
        label: ["tools.next-problem", "Next Problem"],
        group: "find",
        menu: "edit",
        key: "F8",
        run: (view) => void nextDiagnostic(view),
      },
      {
        id: "rename",
        label: ["tools.rename", "Rename Symbol…"],
        group: "change",
        menu: "edit",
        key: "F2",
        context: true,
        run: rename,
      },
      {
        id: "format",
        label: ["tools.format", "Format Document"],
        group: "change",
        menu: "edit",
        key: "Shift+Alt+F",
        context: true,
        run: (view) => void format(view),
      },
    ],
    status: (view) => {
      let errors = 0;
      forEachDiagnostic(view.state, (d) => {
        if (d.severity === "error") errors++;
      });
      const all = diagnosticCount(view.state);
      if (!all) return [];
      return [
        {
          id: "problems",
          label: String(errors || all),
          icon: errors ? "circle-x" : "alert",
          menu: "statusbar",
          menuOnly: true,
          run: () => void nextDiagnostic(view),
        },
      ];
    },
    dispose: () => client.disconnect(),
  };
}

/** One request of the protocol about one text. */
export interface ServerRequest {
  uri: string;
  /** The text as the editor has it, unsaved. */
  text: string;
  /** "textDocument/hover", … */
  method: string;
  params: unknown;
}

/** A server made of `ask`, which answers one request about one text and keeps nothing between two:
 * a command of a fragment. It is asked for a text's problems (`textDocument/diagnostic`) when it
 * is opened, when its typing stops, and with `recheck` (another file changed). What `ask` fails on is
 * answered with nothing. */
export function commandTransport(
  capabilities: ServerCapabilities,
  ask: (request: ServerRequest) => Promise<unknown>,
): Transport & { recheck(uri: string): void } {
  const handlers = new Set<(message: string) => void>();
  const docs = new Map<string, { text: string; version: number }>();
  /** The files whose problems are being asked for, one question at a time. */
  const checking = new Set<string>();
  /** Those of them to ask for again: something else changed meanwhile. */
  const again = new Set<string>();
  /** The files whose problems are asked for once typing stops. */
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  const forget = (uri: string) => {
    clearTimeout(waiting.get(uri));
    waiting.delete(uri);
  };
  const checkSoon = (uri: string) => {
    forget(uri);
    const timer = setTimeout(() => {
      waiting.delete(uri);
      void check(uri);
    }, CHECK_AFTER);
    waiting.set(uri, timer);
  };
  const send = (message: object) => {
    const text = JSON.stringify({ jsonrpc: "2.0", ...message });
    for (const handler of [...handlers]) handler(text);
  };
  const answer = async (uri: string, method: string, params: unknown) => {
    try {
      return (await ask({ uri, text: docs.get(uri)?.text ?? "", method, params })) ?? null;
    } catch {
      return null;
    }
  };
  const check = async (uri: string) => {
    const doc = docs.get(uri);
    // (one that is being asked for sees by itself that the text has moved on)
    if (!doc || checking.has(uri) || !handlers.size) return;
    checking.add(uri);
    again.delete(uri);
    const { version } = doc;
    const report = await answer(uri, "textDocument/diagnostic", { textDocument: { uri } });
    checking.delete(uri);
    const { items: diagnostics = [] } = (report ?? {}) as { items?: lsp.Diagnostic[] };
    send({ method: "textDocument/publishDiagnostics", params: { uri, version, diagnostics } });
    const now = docs.get(uri);
    const moved = now && (now.version !== version || again.has(uri));
    if (moved && !waiting.has(uri)) checkSoon(uri);
  };
  const notified: Record<string, (params: never) => void> = {
    "textDocument/didOpen": ({ textDocument: { uri, text, version } }: DidOpen) => {
      docs.set(uri, { text, version });
      void check(uri);
    },
    "textDocument/didChange": ({ textDocument: { uri, version }, contentChanges }: DidChange) => {
      docs.set(uri, { text: contentChanges.at(-1)?.text ?? "", version });
      checkSoon(uri);
    },
    "textDocument/didClose": ({ textDocument: { uri } }: DidClose) => {
      forget(uri);
      docs.delete(uri);
    },
  };
  return {
    recheck: (uri) => {
      if (!docs.has(uri)) return;
      if (checking.has(uri)) again.add(uri);
      checkSoon(uri);
    },
    send(message) {
      const { id, method, params } = JSON.parse(message);
      if (id === undefined) return notified[method]?.(params as never);
      if (method === "initialize") {
        // every change sends the whole text: it goes no further than this page
        const result = { capabilities: { ...capabilities, textDocumentSync: 1 } };
        // after `send` returns: the client waits for the answer from then on
        queueMicrotask(() => send({ id, result }));
      } else
        void answer(params?.textDocument?.uri, method, params).then((result) =>
          send({ id, result }),
        );
    },
    subscribe: (handler) => void handlers.add(handler),
    unsubscribe(handler) {
      handlers.delete(handler);
      if (!handlers.size) for (const uri of [...waiting.keys()]) forget(uri);
    },
  };
}

type DidOpen = { textDocument: { uri: string; text: string; version: number } };
type DidChange = {
  textDocument: { uri: string; version: number };
  contentChanges: { text: string }[];
};
type DidClose = { textDocument: { uri: string } };
