// What the Markdown editor offers while a link or a picture is typed, as the rich-text editor of the
// same files does: `[[` a note or a file, `#` in it a heading, `![` a picture, and the same files
// where an address stands, `[words](`. What is chosen is written as Markdown.

import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import type { InstanceContext } from "@statewalker/core.sdk/client";
import {
  best,
  hrefTo,
  isNote,
  isPicture,
  nameOfNote,
  pathOf,
  SHOWN,
  slugsOf,
} from "@statewalker/system.files/addresses";
import { FindFiles } from "@statewalker/system.files/api";
import { type Heading, OutlineOf } from "./api.js";
import { headingSources } from "./render.js";

/** Something to link to. */
interface Target {
  label: string;
  detail?: string;
  /** A note: among equals it comes before other files. */
  note?: boolean;
  href: string;
}

const FRESH = 5000;

/** The files of the project of the note at `uri`, as its member sees them. */
export function targetsOf(uri: string, context: Pick<InstanceContext, "run">) {
  let asked: { at: number; project: Promise<{ root: string; paths: string[] }> } | undefined;
  const read = async () => {
    const { projects } = (await context.run(FindFiles.id, {})) as {
      projects: { uri: string; paths: string[] }[];
    };
    return (
      projects
        .map((p) => ({ root: p.uri.replace(/\/+$/, ""), paths: p.paths }))
        .filter(({ root }) => uri.startsWith(`${root}/`))
        .sort((a, b) => b.root.length - a.root.length)[0] ?? { root: "", paths: [] }
    );
  };
  return async (query: string, own: string, pictures: boolean): Promise<Target[]> => {
    if (!asked || Date.now() - asked.at > FRESH) asked = { at: Date.now(), project: read() };
    const { root, paths } = await asked.project.catch(() => {
      asked = undefined;
      return { root: "", paths: [] };
    });
    const from = pathOf(uri, "", root) ?? "";
    const file = (path: string): Target => ({
      label: isNote(path) ? nameOfNote(path) : path.slice(path.lastIndexOf("/") + 1),
      ...(path.includes("/") ? { detail: path.slice(0, path.lastIndexOf("/")) } : {}),
      note: isNote(path),
      href: hrefTo(path, from),
    });
    const files = paths.filter((path) => path !== from);
    if (pictures) return best(query, files.filter(isPicture).map(file));
    const cut = query.indexOf("#");
    if (cut < 0) return best(query, files.map(file));
    // the headings of the note named before the `#`, else of this one
    const name = query.slice(0, cut).trim();
    const named = best(
      name,
      files.filter(isNote).map((path) => ({ ...file(path), path })),
    )[0];
    if (name && !named) return [];
    const titles = name
      ? (
          (await context.run(OutlineOf.id, {
            uri: addressIn(root, named?.path ?? ""),
          })) as Heading[]
        ).map((h) => h.text)
      : headingSources(own).map(words);
    const slugs = slugsOf(titles);
    return best(
      query.slice(cut + 1),
      titles.map((label, i) => ({
        label,
        ...(name && named ? { detail: named.label } : {}),
        href: `${name ? (named?.href ?? "") : ""}#${encodeURIComponent(slugs[i] ?? "")}`,
      })),
    );
  };
}

const addressIn = (root: string, path: string) =>
  `${root}/${path.replace(/[%#?]/g, encodeURIComponent)}`;
/** A heading's words, without the marks around some of them. */
const words = (source: string) => source.replace(/[*_`]/g, "").trim();

/** Whether a text is an address as it stands, not words to look for. */
const isAddress = (text: string) => /^(?:[a-z][a-z0-9+.-]*:|\/|\.{1,2}\/|www\.)/i.test(text);
/** A name as the text of a link: what would end it is escaped. */
const textOf = (label: string) => label.replace(/[[\]\\]/g, "\\$&");

/** What is being typed at the end of `line`: a link or a picture not closed yet, or an address. */
export function typedLink(line: string) {
  const open = /(!?)\[\[([^\]\n]*)$/.exec(line) ?? /(!)\[([^\][\n]*)$/.exec(line);
  if (open) return { at: open.index, picture: !!open[1], query: open[2] ?? "", address: false };
  const address = /(!?)\[((?:[^\]\\\n]|\\.)*)\]\(([^()\s]*)$/.exec(line);
  if (!address || isAddress(address[3] ?? "")) return undefined;
  const query = address[3] ?? "";
  // chosen, the whole of it is written again: a link without words takes the name
  return { at: address.index, picture: !!address[1], query, text: address[2], address: true };
}

/** Offers what a link can lead to, as it is typed. */
export const linking = (uri: string, context: Pick<InstanceContext, "run">) =>
  autocompletion({ override: [linkSource(uri, context)], icons: false });

export function linkSource(uri: string, context: Pick<InstanceContext, "run">) {
  const targets = targetsOf(uri, context);
  return async (at: CompletionContext): Promise<CompletionResult | null> => {
    const { state, pos } = at;
    const line = state.doc.lineAt(pos);
    const typed = typedLink(state.sliceDoc(line.from, pos));
    if (!typed || inCode(at)) return null;
    const found = await targets(typed.query, state.doc.toString(), typed.picture).catch(() => []);
    if (at.aborted || !found.length) return null;
    const from = line.from + typed.at;
    return {
      from,
      filter: false,
      options: found.slice(0, SHOWN).map(
        ({ label, detail, href }): Completion => ({
          label,
          ...(detail ? { detail } : {}),
          apply(view: EditorView, _chosen: Completion, _from: number, to: number) {
            const text = typed.text || textOf(typed.picture ? label.replace(/\.\w+$/, "") : label);
            const insert = `${typed.picture ? "!" : ""}[${text}](${href})`;
            // the brackets that the editor closed by itself
            const after = view.state.sliceDoc(to, to + 2);
            const closed = typed.address ? /^\)?/ : /^\]{0,2}/;
            const end = to + (closed.exec(after)?.[0].length ?? 0);
            view.dispatch({
              changes: { from, to: end, insert },
              selection: { anchor: from + insert.length },
              userEvent: "input.complete",
              scrollIntoView: true,
            });
          },
        }),
      ),
    };
  };
}

const inCode = ({ state, pos }: CompletionContext) => {
  for (
    let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(
      state,
    ).resolveInner(pos, -1);
    node;
    node = node.parent
  )
    if (/Code/.test(node.name)) return true;
  return false;
};
