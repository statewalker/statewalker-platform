// The JavaScript fragment's work on a syntax tree: parse (Lezer, TypeScript dialect) into JSON,
// remove types, print minified, list the declarations. A PROTOTYPE stripper: it handles type
// annotations, parameter lists, interfaces, type aliases, `as`, `!`, `implements`, modifiers and
// `import type`; anything that needs code emitted (enums, namespaces, parameter properties,
// decorators) is refused by name, never printed wrong. A real compiler fragment (TypeScript,
// esbuild, oxc) would provide the same views at a higher priority.

import { parser } from "@lezer/javascript";
import type { SyntaxNode } from "./api.js";

const ts = parser.configure({ dialect: "ts" });

export function parse(text: string): SyntaxNode {
  const toJson = (cursor: ReturnType<typeof tree.cursor>): SyntaxNode => {
    const node: SyntaxNode = { type: cursor.name, from: cursor.from, to: cursor.to };
    if (cursor.firstChild()) {
      node.children = [];
      do node.children.push(toJson(cursor));
      while (cursor.nextSibling());
      cursor.parent();
    }
    return node;
  };
  const tree = ts.parse(text);
  return toJson(tree.cursor());
}

/** Nodes removed whole. */
const TYPES = new Set([
  "TypeAnnotation",
  "TypeParamList",
  "TypeArgList",
  "Privacy",
  "readonly",
  "abstract",
  "declare",
  "override",
]);
const DECLARATIONS = new Set(["InterfaceDeclaration", "TypeAliasDeclaration"]);
const REFUSED = new Set([
  "EnumDeclaration",
  "NamespaceDeclaration",
  "ModuleDeclaration",
  "Decorator",
  "AbstractClassDeclaration",
]);
const TYPE_NODES =
  /Type$|^TypeName$|^ParenthesizedType$|^TypeofType$|^KeyofType$|^LiteralType$|^IndexedType$/;

const text = (source: string, n: SyntaxNode) => source.slice(n.from, n.to);

/** The ranges of `source` that are TypeScript only, in order. Throws on what it cannot remove. */
export function typeRanges(source: string, root: SyntaxNode): [number, number][] {
  const ranges: [number, number][] = [];
  const visit = (n: SyntaxNode, parent?: SyntaxNode) => {
    if (n.type === "⚠")
      throw new Error(
        `Not supported by the prototype's type stripper: a syntax error at ${n.from}`,
      );
    if (REFUSED.has(n.type))
      throw new Error(`Not supported by the prototype's type stripper: ${n.type} at ${n.from}`);
    if (
      n.type === "ParamList" &&
      n.children?.some((c) => c.type === "Privacy" || c.type === "readonly")
    )
      throw new Error(
        `Not supported by the prototype's type stripper: parameter properties at ${n.from}`,
      );
    if (TYPES.has(n.type) || DECLARATIONS.has(n.type)) {
      // `export interface …`: the export goes with it
      if (DECLARATIONS.has(n.type) && parent?.type === "ExportDeclaration") return;
      ranges.push([n.from, n.to]);
      return;
    }
    if (
      n.type === "ExportDeclaration" &&
      n.children?.some((c, i) => DECLARATIONS.has(c.type) || (i === 1 && c.type === "type"))
    ) {
      ranges.push([n.from, n.to]);
      return;
    }
    if (n.type === "ImportDeclaration" && n.children?.[1]?.type === "type") {
      ranges.push([n.from, n.to]);
      return;
    }
    const kids = n.children ?? [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i] as SyntaxNode;
      const next = kids[i + 1];
      // `x as T`, `implements A, B`
      if ((k.type === "as" || k.type === "satisfies") && next && TYPE_NODES.test(next.type)) {
        ranges.push([k.from, next.to]);
        i++;
        continue;
      }
      if (k.type === "implements") {
        let j = i + 1;
        while (
          kids[j] &&
          (TYPE_NODES.test((kids[j] as SyntaxNode).type) ||
            text(source, kids[j] as SyntaxNode) === ",")
        )
          j++;
        ranges.push([k.from, (kids[j - 1] as SyntaxNode).to]);
        i = j - 1;
        continue;
      }
      // `{ type X, Y }`: the type-only specifier and its comma
      if (n.type === "ImportGroup" && k.type === "type" && next) {
        const comma = kids[i + 2];
        const end = comma && text(source, comma) === "," ? comma.to : next.to;
        ranges.push([k.from, end]); // the space before it goes too (stripTypes)
        i += comma && text(source, comma) === "," ? 2 : 1;
        continue;
      }
      // `a?: T`, `x?: T`, `y!: T`: the marker before a type annotation
      if (
        (k.type === "Optional" || (k.type === "LogicOp" && text(source, k) === "!")) &&
        next?.type === "TypeAnnotation"
      ) {
        ranges.push([k.from, k.to]);
        continue;
      }
      // `x!`
      if (n.type === "PostfixExpression" && k.type === "LogicOp" && text(source, k) === "!") {
        ranges.push([k.from, k.to]);
        continue;
      }
      // `<T>x`
      if (n.type === "PrefixCast" && k.type !== "<" && k.type !== ">" && i < kids.length - 1) {
        ranges.push([k.from, k.to]);
        continue;
      }
      if (n.type === "PrefixCast" && (k.type === "<" || k.type === ">")) {
        ranges.push([k.from, k.to]);
        continue;
      }
      visit(k, n);
    }
  };
  visit(root);
  return ranges.sort((a, b) => a[0] - b[0]);
}

/** The source without its types: the same text, comments and lines kept, types cut out. */
export function stripTypes(source: string, root: SyntaxNode): string {
  let out = "";
  let at = 0;
  for (const [from, to] of typeRanges(source, root)) {
    if (from < at) continue;
    let start = from;
    let end = to;
    // a whole statement removed: its line goes too; an `as T`: the space before it
    if (
      /^\s*$/.test(source.slice(source.lastIndexOf("\n", from - 1) + 1, from)) &&
      source[end] === "\n"
    )
      end++;
    else while (start > at && source[start - 1] === " ") start--;
    out += source.slice(at, start);
    at = end;
  }
  return out + source.slice(at);
}

const WORD = /[\w$]/;
const COMMENTS = new Set(["LineComment", "BlockComment"]);

/** The JavaScript, printed from the tree: tokens only, no comments, one space where two words
 * would merge, a newline where it ends a statement without a semicolon. */
export function minify(source: string, root: SyntaxNode): string {
  const removed = typeRanges(source, root);
  const inRemoved = (n: SyntaxNode) => removed.some(([f, t]) => n.from >= f && n.to <= t);
  const tokens: SyntaxNode[] = [];
  const collect = (n: SyntaxNode) => {
    if (COMMENTS.has(n.type) || inRemoved(n)) return;
    // a template literal is one token: its text and its interpolations, as written
    if (n.type === "TemplateString") {
      if (removed.some(([f, t]) => f >= n.from && t <= n.to))
        throw new Error(
          `Not supported by the prototype's minifier: types inside a template literal at ${n.from}`,
        );
      tokens.push(n);
    } else if (!n.children) tokens.push(n);
    else for (const c of n.children) collect(c);
  };
  collect(root);
  let out = "";
  let prev: SyntaxNode | undefined;
  for (const t of tokens) {
    const s = text(source, t);
    if (!s) continue;
    if (prev) {
      const gap = source.slice(prev.to, t.from);
      const last = out[out.length - 1] ?? "";
      // a line break that may end a statement first: it also keeps two words apart
      if (gap.includes("\n") && !/[;{},([]$/.test(out) && !/^[)\]},.;]/.test(s)) out += "\n";
      else if (WORD.test(last) && WORD.test(s[0] ?? "")) out += " ";
      else if ((last === "+" && s[0] === "+") || (last === "-" && s[0] === "-")) out += " ";
    }
    out += s;
    prev = t;
  }
  return out;
}

export interface Declaration {
  kind: string;
  name: string;
  exported: boolean;
  doc?: string;
}

const KINDS: Record<string, string> = {
  FunctionDeclaration: "function",
  ClassDeclaration: "class",
  InterfaceDeclaration: "interface",
  TypeAliasDeclaration: "type",
  EnumDeclaration: "enum",
  VariableDeclaration: "",
};

/** The top-level declarations, with the `/** … *\/` comment before each. */
export function declarations(source: string, root: SyntaxNode): Declaration[] {
  const out: Declaration[] = [];
  let doc: string | undefined;
  for (const n of root.children ?? []) {
    if (n.type === "BlockComment" && text(source, n).startsWith("/**")) {
      doc = text(source, n)
        .replace(/^\/\*\*|\*\/$/g, "")
        .replace(/^\s*\* ?/gm, "")
        .trim();
      continue;
    }
    const exported = n.type === "ExportDeclaration";
    const d = exported ? n.children?.find((c) => c.type in KINDS) : n.type in KINDS ? n : undefined;
    if (d) {
      const nameNode = d.children?.find(
        (c) => c.type === "VariableDefinition" || c.type === "TypeDefinition",
      );
      const kind = KINDS[d.type] || text(source, d.children?.[0] as SyntaxNode);
      if (nameNode)
        out.push({ kind, name: text(source, nameNode), exported, ...(doc ? { doc } : {}) });
    }
    if (!COMMENTS.has(n.type)) doc = undefined;
  }
  return out;
}
