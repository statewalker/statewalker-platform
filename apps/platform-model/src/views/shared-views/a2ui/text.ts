// COPIED from statewalker-shared packages/shared-views/src/a2ui/text.ts at 9dc9573 (NOTES.md §13).
// A text rendering of a client's surfaces, for CLIs and logs: each surface printed from its A2UI
// components and data model alone (resolved by `resolveSurface`), without a DOM or an A2UI
// library. One box per surface:
//
//   ┌─ form
//   │ ▌ Describe a place
//   │ Name*: [Louvre]
//   │ Latitude* (-90..90): [120] ~  ⚠ Latitude must be a number from -90 to 90
//   │ [▶ Submit]   [ Reset view ]
//   │ ! invalid: lat must be from -90 to 90
//   └─

import { resolveSurface, type SurfaceContent, type SurfaceNode } from "./tree.ts";

/** What the text rendering reads from a client (the `ClientStub` is one). */
export interface TextClient {
  surfaceIds(): string[];
  surface(surfaceId: string): SurfaceContent | undefined;
  /** Whether a write of this client at (or around) `path` waits for its answer. */
  hasPending(surfaceId: string, path: string): boolean;
}

/** What a component printer gets besides its node. */
export interface TextContext {
  client: TextClient;
  surfaceId: string;
  /** The lines of another node (a child), as the rendering prints it. */
  render(node: SurfaceNode): string[];
  /** Whether a write of this client at `path` waits for its answer. */
  pending(path: string): boolean;
}

/** Prints a component as lines (none: nothing). */
export type ComponentText = (node: SurfaceNode, ctx: TextContext) => string[];

export interface TextOptions {
  /** Printers by component type: an app's own components (a map), or a replacement of a built-in
   * one. A type with none and no built-in printer prints a generic line. */
  components?: Readonly<Record<string, ComponentText>>;
}

const str = (v: unknown): string =>
  v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v);

/** Markdown-lite: a heading `## Title` prints `▌ Title`, `**bold**` prints `bold`. */
const md = (text: string): string[] =>
  text.split("\n").map((l) => l.replace(/^#{1,6}\s+(.*)$/, "▌ $1").replace(/\*\*(.*?)\*\*/g, "$1"));

const READ_ONLY = " (read-only)";
const readOnly = (node: SurfaceNode) => (node.hints.readOnly === true ? READ_ONLY : "");

/** A numeric check's range: `(min..max)`, either end open. */
function rangeOf(node: SurfaceNode): string {
  const args = node.checks.find((c) => c.call === "numeric")?.args ?? {};
  const min = typeof args.min === "number" ? args.min : undefined;
  const max = typeof args.max === "number" ? args.max : undefined;
  return min === undefined && max === undefined ? "" : ` (${min ?? ""}..${max ?? ""})`;
}

const builtIn: Record<string, ComponentText> = {
  Card: (node, ctx) => node.children.flatMap(ctx.render),
  Column: (node, ctx) => node.children.flatMap(ctx.render),
  List: (node, ctx) => node.children.flatMap(ctx.render),
  Row: (node, ctx) => {
    const line = node.children
      .map((c) => ctx.render(c).join(" "))
      .filter(Boolean)
      .join("   ");
    return line ? [line] : [];
  },
  Text: (node) => {
    const text = str(node.props.text);
    if (!text) return [];
    const lines = md(text);
    const tone = node.hints.tone;
    // A notice (such as a run's refusal, shown to its runner only) prints on one line, marked.
    if (tone === "error") return [`! ${lines.join(" ")}`];
    if (typeof tone === "string" && tone) return [`[${tone}] ${lines.join(" ")}`];
    return lines;
  },
  TextField: (node, ctx) => {
    const required = node.checks.some((c) => c.call === "required") ? "*" : "";
    const path = node.paths.value;
    const pending = path !== undefined && ctx.pending(path) ? " ~" : "";
    const value = str(node.props.value);
    // An empty field's `required` failure is what the mark says already.
    const problem = value !== "" ? node.problems[0] : undefined;
    const error = problem ? `  ⚠ ${problem}` : "";
    const label = `${str(node.props.label) || node.id}${required}${rangeOf(node)}`;
    return [`${label}: [${value}]${pending}${readOnly(node)}${error}`];
  },
  Button: (node, ctx) => {
    const label = node.children.flatMap(ctx.render).join(" ") || node.id;
    return [node.props.variant === "primary" ? `[▶ ${label}]` : `[ ${label} ]`];
  },
};

/** A component with no printer: its type and id, then its children. */
const generic: ComponentText = (node, ctx) => [
  `<${node.component} ${node.id}>${readOnly(node)}`,
  ...node.children.flatMap(ctx.render),
];

/** One surface as text (empty for a surface the client does not show). */
export function surfaceText(client: TextClient, surfaceId: string, options: TextOptions = {}) {
  const surface = client.surface(surfaceId);
  if (!surface) return "";
  const own = options.components ?? {};
  const ctx: TextContext = {
    client,
    surfaceId,
    render: (node) => {
      const print = Object.hasOwn(own, node.component)
        ? own[node.component]
        : Object.hasOwn(builtIn, node.component)
          ? builtIn[node.component]
          : generic;
      return (print ?? generic)(node, ctx);
    },
    pending: (path) => client.hasPending(surfaceId, path),
  };
  const root = resolveSurface(surface);
  const body = root ? ctx.render(root) : ["(empty)"];
  return [`┌─ ${surfaceId}`, ...body.map((l) => `│ ${l}`), "└─"].join("\n");
}

/** Every surface the client shows, as text, in the order they opened. */
export function clientText(client: TextClient, options: TextOptions = {}): string {
  return client
    .surfaceIds()
    .map((id) => surfaceText(client, id, options))
    .join("\n");
}
