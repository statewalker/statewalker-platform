// TypeScript's language service in the terms of the Language Server Protocol: what each method
// answers about a file as its caller sees it (./projects.ts). The `lsp` command answers with these, and
// the page's editor reads what there is in `CAPABILITIES`. A new name is not here: `RenameSymbol`
// writes the other files itself, all of them or none, by the caller's rights.

import { childUri } from "@statewalker/core.sdk";
import type * as lsp from "vscode-languageserver-types";
import type { ProjectFile } from "./projects.js";

/** What the server can do, as it says to a client. */
export const CAPABILITIES = {
  // a letter asks by itself; in a name, a digit and a "$" do too
  completionProvider: { triggerCharacters: [".", "$", ..."0123456789"] },
  hoverProvider: true,
  signatureHelpProvider: { triggerCharacters: ["(", ",", "<"], retriggerCharacters: [")"] },
  definitionProvider: true,
  referencesProvider: true,
  documentFormattingProvider: true,
  diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: false },
};

/** The protocol's kind of a completion, for TypeScript's. */
const KINDS: Record<string, lsp.CompletionItemKind> = {
  method: 2,
  function: 3,
  "local function": 3,
  var: 6,
  let: 6,
  "local var": 6,
  parameter: 6,
  alias: 6,
  class: 7,
  interface: 8,
  module: 9,
  property: 10,
  getter: 10,
  setter: 10,
  enum: 13,
  keyword: 14,
  "enum member": 20,
  const: 21,
  type: 25,
  "type parameter": 25,
};
const SEVERITIES = { error: 1, warning: 2, info: 3 } as const;

/** The service answers with this many completions at most: with as many, there may be others. */
const MANY = 500;

/** The protocol's positions in `text`: 0-based lines, and characters as JavaScript counts them. */
function linesOf(text: string) {
  const starts = [0];
  for (const { 0: end, index } of text.matchAll(/\r\n?|\n/g)) starts.push(index + end.length);
  return {
    offset({ line, character }: lsp.Position): number {
      const start = starts[Math.max(0, line)] ?? text.length;
      const next = starts[line + 1] ?? text.length + 1;
      return Math.min(start + Math.max(0, character), Math.max(start, next - 1), text.length);
    },
    range(from: number, to: number): lsp.Range {
      return { start: position(from), end: position(to) };
    },
  };
  function position(offset: number): lsp.Position {
    let [low, high] = [0, starts.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((starts[middle] ?? 0) <= offset) low = middle;
      else high = middle - 1;
    }
    return { line: low, character: offset - (starts[low] ?? 0) };
  }
}

/** The place of a 1-based line and column. */
const pointOf = ({ line, column }: { line: number; column: number }): lsp.Range => {
  const at = { line: line - 1, character: column - 1 };
  return { start: at, end: at };
};

/** A comment as Markdown: TypeScript gives it as text, where `Promise<T>` is no tag. */
const asMarkdown = (documentation: string) =>
  documentation.replace(
    /(```[\s\S]*?(?:```|$)|`[^`\n]*`)|</g,
    (_, code: string | undefined) => code ?? "&lt;",
  );

const markdown = (value: string): lsp.MarkupContent => ({ kind: "markdown", value });

type Answer = (file: ProjectFile, params: { position?: lsp.Position }) => Promise<unknown>;

/** `answer` with the offset of the request's position. */
const at =
  (
    answer: (
      file: ProjectFile,
      offset: number,
      lines: ReturnType<typeof linesOf>,
    ) => Promise<unknown>,
  ): Answer =>
  (file, { position }) => {
    const lines = linesOf(file.text ?? "");
    const { line = 0, character = 0 } = position ?? {};
    return answer(file, lines.offset({ line: Number(line), character: Number(character) }), lines);
  };

/** What answers each method; nothing for the protocol's null. */
export const METHODS: Record<string, Answer> = {
  "textDocument/completion": at(async (file, offset, lines) => {
    // a number is no name: the service would list everything there is
    if (/(?:^|[^\w$])\d[\w$]*$/.test((file.text ?? "").slice(Math.max(0, offset - 100), offset)))
      return { isIncomplete: false, items: [] } satisfies lsp.CompletionList;
    const { from, entries } = await file.ask("completions", offset);
    const range = lines.range(from, offset);
    return {
      isIncomplete: entries.length >= MANY,
      items: entries.map(
        ({ name, kind, insert }, i): lsp.CompletionItem => ({
          label: name,
          kind: KINDS[kind] ?? 1,
          detail: kind,
          // the service's order: the best first
          sortText: String(i).padStart(4, "0"),
          textEdit: { range, newText: insert ?? name },
        }),
      ),
    } satisfies lsp.CompletionList;
  }),
  "textDocument/hover": at(async (file, offset, lines) => {
    const info = await file.ask("quickInfo", offset);
    if (!info) return undefined;
    const { text, documentation, from, to } = info;
    return {
      contents: markdown(
        `\`\`\`typescript\n${text}\n\`\`\`${documentation ? `\n\n${asMarkdown(documentation)}` : ""}`,
      ),
      range: lines.range(from, to),
    } satisfies lsp.Hover;
  }),
  "textDocument/signatureHelp": at(async (file, offset) => {
    const help = await file.ask("signatures", offset);
    if (!help) return undefined;
    const said = ({ documentation }: { documentation?: string }) =>
      documentation ? { documentation: markdown(asMarkdown(documentation)) } : {};
    return {
      signatures: help.signatures.map((s) => ({
        label: s.label,
        ...said(s),
        parameters: s.parameters.map((p) => ({ label: p.label, ...said(p) })),
      })),
      activeSignature: help.active,
      activeParameter: help.parameter,
    } satisfies lsp.SignatureHelp;
  }),
  "textDocument/definition": at(async (file, offset) =>
    // a library's declaration is no file of the workspace
    (await file.ask("definition", offset)).flatMap((d): lsp.Location[] =>
      d.path ? [{ uri: childUri(file.root, d.path), range: pointOf(d) }] : [],
    ),
  ),
  // each with its line's `text`, for a list of them
  "textDocument/references": at(async (file, offset) =>
    (await file.ask("references", offset)).map((r) => ({
      uri: childUri(file.root, r.path),
      range: pointOf(r),
      text: r.text,
    })),
  ),
  "textDocument/formatting": async (file) => {
    const lines = linesOf(file.text ?? "");
    return (await file.ask("format")).map(
      ({ from, to, text }): lsp.TextEdit => ({ range: lines.range(from, to), newText: text }),
    );
  },
  "textDocument/diagnostic": async (file) => {
    const lines = linesOf(file.text ?? "");
    return {
      kind: "full",
      items: (await file.ask("diagnostics")).map(
        ({ from, to, severity, code, message }): lsp.Diagnostic => ({
          range: lines.range(from, to),
          severity: SEVERITIES[severity],
          code,
          source: "ts",
          message,
        }),
      ),
    };
  },
};
