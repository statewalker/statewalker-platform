// A text's outline from its syntax, for every editor made by `createCodeEditor`: Markdown's
// headings, a module's declarations, JSON's keys, a stylesheet's rules, a page's elements. It is
// read from the tree the editor already has for its colours, so it is of the text as typed, and
// needs no request to the runtime.

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, Extension } from "@codemirror/state";
import { EditorView, type PluginValue, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import {
  type DocumentOutline,
  entryId,
  headingEntries,
  type OutlineEntry,
} from "@statewalker/core.sdk/client";

type Tree = ReturnType<typeof syntaxTree>;
type SyntaxNode = Tree["topNode"];
type Range = { from: number; to: number };

/** The most entries an outline lists. */
export const MAX_ENTRIES = 2000;
/** How long the text rests before it is read again, and how long one reading may take, in ms. */
const PAUSE = 200;
const PARSE_TIME = 50;

/** Where an entry is: its extent, and where the cursor goes. */
interface Extent {
  id: string;
  from: number;
  to: number;
  at: number;
}

export interface TextOutline {
  entries: OutlineEntry[];
  /** The entries' extents, in the text's order: a parent before its children. */
  extents: Extent[];
  more: boolean;
}

/** What a node of the tree is in the outline: an entry (`label`), or nothing itself; and the nodes
 * to look into (none: those inside are no part of it). */
interface Part {
  label?: string;
  kind?: string;
  at?: number;
  /** Where it ends, when that is after the node itself (a constant's function). */
  to?: number;
  inside?: readonly SyntaxNode[];
}
type Read = (node: SyntaxNode, text: (range: Range) => string) => Part;

const childrenOf = (node: SyntaxNode): SyntaxNode[] => {
  const list: SyntaxNode[] = [];
  for (let n = node.firstChild; n; n = n.nextSibling) list.push(n);
  return list;
};

const DECLARATIONS: Record<string, string> = {
  FunctionDeclaration: "function",
  ClassDeclaration: "class",
  InterfaceDeclaration: "interface",
  TypeAliasDeclaration: "type",
  EnumDeclaration: "enum",
  NamespaceDeclaration: "namespace",
  MethodDeclaration: "method",
  MethodType: "method",
  PropertyDeclaration: "property",
  PropertyType: "property",
};
const NAMES = new Set([
  "VariableDefinition",
  "TypeDefinition",
  "PropertyDefinition",
  "PrivatePropertyDefinition",
]);
const FUNCTIONS = new Set(["ArrowFunction", "FunctionExpression", "ClassExpression"]);

/** Whether a node is in a function's body: a variable there is a detail, unless it is a function. */
function inFunction(node: SyntaxNode): boolean {
  for (let n = node.parent; n; n = n.parent)
    if (n.name === "FunctionDeclaration" || n.name === "MethodDeclaration" || FUNCTIONS.has(n.name))
      return true;
  return false;
}

const script: Read = (node, text) => {
  const inside = childrenOf(node);
  const kind = DECLARATIONS[node.name];
  if (kind) {
    const name = inside.find((n) => NAMES.has(n.name));
    const accessor = kind === "method" && inside.find((n) => n.name === "get" || n.name === "set");
    // `export default function () {}`
    return {
      label: name ? text(name) : "default",
      kind: accessor ? accessor.name : kind,
      at: (name ?? node).from,
      inside,
    };
  }
  if (node.name === "VariableDefinition" && node.parent?.name === "VariableDeclaration") {
    let value = node.nextSibling;
    while (value && value.name !== "Equals" && value.name !== ",") value = value.nextSibling;
    const given = value?.name === "Equals" ? value.nextSibling : null;
    const callable = !!given && FUNCTIONS.has(given.name);
    if (!callable && inFunction(node)) return {};
    const word = node.parent.firstChild;
    return {
      label: text(node),
      kind: callable ? "function" : word ? text(word) : undefined,
      to: given?.to,
      inside: callable && given ? [given] : [],
    };
  }
  // a declared function's body is its own entry's, not its declaration's a second time
  if (node.name === "VariableDeclaration")
    return {
      inside: inside.filter((n, i) => {
        const named = inside[i - 1]?.name === "Equals" && FUNCTIONS.has(n.name);
        return !named;
      }),
    };
  return { inside };
};

const json: Read = (node, text) => {
  const inside = childrenOf(node);
  if (node.name === "Property") {
    const name = inside.find((n) => n.name === "PropertyName");
    if (!name) return {};
    const raw = text(name);
    let label = raw;
    try {
      label = String(JSON.parse(raw));
    } catch {
      // half typed: as it is written
    }
    return { label, inside: inside.filter((n) => n !== name) };
  }
  if (node.parent?.name === "Array") {
    if (node.name !== "Object" && node.name !== "Array") return {};
    let at = 0;
    for (let n = node.prevSibling; n; n = n.prevSibling) if (/^[A-Z]/.test(n.name)) at++;
    return { label: `[${at}]`, inside };
  }
  return { inside };
};

const css: Read = (node, text) => {
  const inside = childrenOf(node);
  const block = inside.find((n) => n.name === "Block" || n.name === "KeyframeList");
  if (!block) return node.name === "StyleSheet" ? { inside } : {};
  const head = text({ from: node.from, to: block.from });
  const keyword = /^@[\w-]+/.exec(head)?.[0];
  const label = (keyword ? head.slice(keyword.length) : head).trim().replace(/\s+/g, " ");
  return {
    label: label || keyword || "…",
    kind: label ? keyword : undefined,
    inside: block.name === "Block" ? childrenOf(block) : [],
  };
};

const markup: Read = (node, text) => {
  const inside = childrenOf(node);
  if (node.name !== "Element") return { inside };
  const tag = inside.find((n) => n.name === "OpenTag" || n.name === "SelfClosingTag");
  const name = tag?.getChild("TagName");
  if (!tag || !name) return { inside };
  const value = (attribute: string) => {
    const a = tag
      .getChildren("Attribute")
      .find((n) => text(n).split("=")[0]?.trim().toLowerCase() === attribute);
    const v = a?.getChild("AttributeValue") ?? a?.getChild("UnquotedAttributeValue");
    return v
      ? text(v)
          .replace(/^["']|["']$/g, "")
          .trim()
      : "";
  };
  const id = value("id");
  const classes = value("class").split(/\s+/).filter(Boolean);
  return { label: [text(name), id && `#${id}`, ...classes.map((c) => `.${c}`)].join(""), inside };
};

const READERS: Record<string, Read> = {
  javascript: script,
  typescript: script,
  json,
  css,
  html: markup,
  xml: markup,
};

/** The end of a front matter (`---`, its keys, `---`), whose last key reads as a heading. */
const frontMatterEnd = (text: string) =>
  /^---\n(?:[^\n]*\n)*?---(?:\n|$)/.exec(text)?.[0].length ?? 0;

function headingsOf(tree: Tree, doc: string): TextOutline {
  const start = frontMatterEnd(doc);
  const found: { level: number; label: string; from: number; to: number }[] = [];
  let more = false;
  tree.iterate({
    enter(n) {
      const level = /^(?:ATX|Setext)Heading(\d)$/.exec(n.name)?.[1];
      if (!level) return !/^(?:Paragraph|Table|FencedCode|CodeBlock|HTMLBlock)$/.test(n.name);
      if (n.from < start) return false;
      if (found.length === MAX_ENTRIES) {
        more = true;
        return false;
      }
      // its words, without the marks around them
      let label = "";
      let at = n.from;
      tree.iterate({
        from: n.from,
        to: n.to,
        enter(part) {
          if (part.from < at || part.to > n.to) return;
          if (!/Mark$|^URL$|^LinkTitle$/.test(part.name)) return;
          label += doc.slice(at, part.from);
          at = part.to;
        },
      });
      label = (label + doc.slice(at, n.to)).trim().replace(/\s+/g, " ");
      found.push({ level: Number(level), label: label || "…", from: n.from, to: doc.length });
      return false;
    },
  });
  found.forEach((h, i) => {
    h.to = found.slice(i + 1).find((next) => next.level <= h.level)?.from ?? doc.length;
  });
  const { entries, ids } = headingEntries(found);
  return {
    entries,
    extents: found.map(({ from, to }, i) => ({ id: ids[i] as string, from, to, at: from })),
    more,
  };
}

/** The outline of `doc` in `language`, from its syntax tree; undefined: the language has none. */
export function outlineOf(language: string, tree: Tree, doc: string): TextOutline | undefined {
  if (language === "markdown") return headingsOf(tree, doc);
  const read = READERS[language];
  if (!read) return undefined;
  const text = (n: Range) => doc.slice(n.from, n.to);
  const extents: Extent[] = [];
  let more = false;
  const visit = (
    node: SyntaxNode,
    into: OutlineEntry[],
    parent: string,
    names: Map<string, number>,
  ) => {
    if (more) return;
    const { label, kind, at, to, inside } = read(node, text);
    if (label === undefined) {
      for (const n of inside ?? []) visit(n, into, parent, names);
      return;
    }
    if (extents.length === MAX_ENTRIES) {
      more = true;
      return;
    }
    const id = entryId(parent, label, names);
    extents.push({ id, from: node.from, to: to ?? node.to, at: at ?? node.from });
    const children: OutlineEntry[] = [];
    into.push({ id, label, ...(kind ? { kind } : {}), children });
    const own = new Map<string, number>();
    for (const n of inside ?? []) visit(n, children, id, own);
  };
  const entries: OutlineEntry[] = [];
  visit(tree.topNode, entries, "", new Map());
  return { entries, extents, more };
}

/** The innermost entry the offset is in. */
export function entryAt(outline: TextOutline, offset: number): string | undefined {
  let found: string | undefined;
  for (const e of outline.extents) {
    if (e.from > offset) break;
    if (offset <= e.to) found = e.id;
  }
  return found;
}

/** Tells `publish` the outline of the editor's text, after each pause in typing, and as its cursor
 * goes from one entry to another. */
export function outlineExtension(
  language: string,
  publish: (outline: DocumentOutline) => void,
): Extension {
  if (language !== "markdown" && !READERS[language]) return [];
  return ViewPlugin.fromClass(
    class implements PluginValue {
      #timer: ReturnType<typeof setTimeout> | undefined;
      #outline: TextOutline | undefined;
      #active: string | undefined;
      constructor(readonly view: EditorView) {
        this.#later();
      }
      update(update: ViewUpdate) {
        if (update.docChanged || syntaxTree(update.startState) !== syntaxTree(update.state))
          this.#later();
        else if (update.selectionSet && this.#timer === undefined && this.#outline) {
          if (entryAt(this.#outline, update.state.selection.main.head) !== this.#active)
            this.#publish(this.#outline);
        }
      }
      destroy() {
        clearTimeout(this.#timer);
      }
      #later() {
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => {
          this.#timer = undefined;
          const { outline, whole } = this.#read(this.view.state);
          if (!whole) this.#later(); // a long text: read on after a pause
          if (outline) this.#publish(outline);
        }, PAUSE);
      }
      /** The outline of what is parsed by now; none while the language's mode loads. */
      #read(state: EditorState): { outline?: TextOutline; whole: boolean } {
        const all = ensureSyntaxTree(state, state.doc.length, PARSE_TIME);
        const tree = all ?? syntaxTree(state);
        if (!tree.length && !all) return { whole: true };
        return { outline: outlineOf(language, tree, state.doc.toString()), whole: !!all };
      }
      #publish(outline: TextOutline) {
        this.#outline = outline;
        this.#active = entryAt(outline, this.view.state.selection.main.head);
        publish({
          entries: outline.entries,
          ...(this.#active ? { active: this.#active } : {}),
          ...(outline.more ? { more: true } : {}),
          go: (id) => this.#go(id),
        });
      }
      #go(id: string) {
        // of the text as it is now: it may have changed since the outline was shown
        const now = this.#read(this.view.state).outline ?? this.#outline;
        const entry = now?.extents.find((e) => e.id === id);
        if (!entry) return;
        this.view.dispatch({
          selection: { anchor: entry.at },
          effects: EditorView.scrollIntoView(entry.at, { y: "start", yMargin: 24 }),
        });
        this.view.focus();
      }
    },
  );
}
