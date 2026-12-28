// The markdown fragment's client half: `MarkdownEditor`, the source in CodeMirror
// (@statewalker/system.files/code-editor) beside its preview, live with what is typed (marked, ./render.ts: raw HTML shown
// as text, only safe links). Three layouts, Edit, Split and Preview, the person's choice, kept by
// this browser. The text is the view object's draft field, shared by every connection; Mod-S
// runs `save`. In the preview, a link to another file opens it (system.files/open), an image next to the
// document is read through the runtime, a link to a heading scrolls to it, and a todo's box ticks
// the line it came from (./tasks.ts), as typing there would.
// Source: statewalker-platform apps/files fragments/org.statewalker.markdown/client (the editor, the preview).
//
// On the client's Workspace (statewalker/statewalker-root#739) it provides `Outline`, the same
// token as the runtime's, over the runtime's read command `OutlineOf`; memoized per resource, so
// it recomputes when the runtime reports the note changed.

import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { provide, proxyCommand, type RuntimeLink } from "@statewalker/core.sdk";
import {
  type ClientElement,
  type ClientRenderer,
  draftText,
  type EditorTool,
  type InstanceContext,
  type OutlineEntry,
} from "@statewalker/core.sdk/client";
import { headingAt } from "@statewalker/system.files/addresses";
import { OpenResource } from "@statewalker/system.files/api";
import { createCodeEditor, labelOf, languageOf } from "@statewalker/system.files/code-editor";
import {
  ID,
  MARKDOWN_EDITOR,
  MARKDOWN_NOTE,
  type MarkdownEditorProps,
  type MarkdownNoteProps,
  Outline,
  OutlineOf,
} from "./api.js";
import { createRenderer, headingSources, placesOf } from "./render.js";
import { tick, todoLines } from "./tasks.js";

type Layout = "edit" | "split" | "preview";
const LAYOUT_KEY = "pm.markdown.layout";
const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};

/** github-like heading slugs, so `[x](#getting-started)` finds its heading. */
const slug = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) =>
  Object.assign(document.createElement(tag), { className });

/** The ids of an outline's entries, in the document's order. */
const entryIds = (entries: readonly OutlineEntry[]): string[] =>
  entries.flatMap((e) => [e.id, ...entryIds(e.children ?? [])]);

/** The preview of `uri`'s Markdown: rendered after a pause in typing, its files through the
 * runtime; `onTick` hears a todo ticked, with its line in the text shown. */
function preview(
  uri: string,
  context: InstanceContext,
  onTick?: (shown: string, line: number, done: boolean) => void,
  options: { remote?: boolean } = {},
) {
  const element = el("div", "sw-markdown min-w-0");
  const render = createRenderer(uri, { embeds: !!context.embed, ...options });
  const places = placesOf((at, slot) => context.embed?.(at, slot) ?? (() => undefined));
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether `node` is of this text, and not of a view shown among it. */
  const isOwn = (node: Element) => {
    const at = node.closest("[data-embed-slot]");
    return !at || !element.contains(at);
  };
  const own = <E extends HTMLElement>(selector: string) =>
    [...element.querySelectorAll<E>(selector)].filter(isOwn);
  const HEADINGS = "h1, h2, h3, h4, h5, h6";
  const boxes = () => own<HTMLInputElement>("input[type=checkbox]");
  /** Each todo's box ticks its line; all stay read-only if they are not the todos found. */
  const live = (text: string) => {
    if (!onTick) return;
    const lines = todoLines(text);
    const drawn = boxes();
    if (lines.length !== drawn.length) return;
    drawn.forEach((box, i) => {
      const line = lines[i];
      if (line === undefined) return;
      box.disabled = false;
      const said = [...(box.closest("li")?.childNodes ?? [])].filter(
        (n) => !/^(UL|OL)$/.test(n.nodeName),
      );
      box.setAttribute(
        "aria-label",
        said
          .map((n) => n.textContent)
          .join("")
          .trim(),
      );
      box.addEventListener("change", () => onTick(text, line, box.checked));
    });
  };
  const now = (text: string) => {
    clearTimeout(timer);
    // drawn anew: the box just ticked by keyboard keeps the focus
    const focused = boxes().indexOf(document.activeElement as HTMLInputElement);
    element.innerHTML = render(text);
    live(text);
    places.drawn(element);
    if (focused >= 0) boxes()[focused]?.focus();
    for (const h of own(HEADINGS)) h.id = slug(h.textContent ?? "");
    for (const img of own<HTMLImageElement>("img[data-file-src]")) {
      const src = img.dataset.fileSrc ?? "";
      const type = IMAGE_TYPES[src.split(".").pop()?.toLowerCase() ?? ""] ?? "image/png";
      void context.content
        .read(src)
        .then((bytes) => {
          if (bytes) img.src = URL.createObjectURL(new Blob([bytes.slice()], { type }));
        })
        .catch(() => undefined);
    }
  };
  element.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a || !isOwn(a)) return;
    if (a.dataset.fileUri) {
      e.preventDefault();
      const uri = a.dataset.fileUri;
      // in the preview's own tab, or in a new one, as a browser's links do
      if (context.open) void context.open(uri, { newTab: e.ctrlKey || e.metaKey });
      else void context.run(OpenResource.id, { uri });
    } else if (a.getAttribute("href")?.startsWith("#")) {
      e.preventDefault();
      const id = decodeURIComponent(a.hash.slice(1));
      own(HEADINGS)
        .find((h) => h.id === id)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
  /** What is drawn. */
  let text = "";
  /** The section asked for before the text came. */
  let wanted: string | undefined;
  const made = {
    element,
    now(next: string) {
      text = next;
      now(text);
      if (wanted !== undefined) made.section(wanted);
    },
    /** Shows its heading `at`, counted from the last one. */
    heading(at: number) {
      own(HEADINGS).at(at)?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    /** Shows the heading of the section `key`; the top for what is before the first. */
    section(key: string) {
      // a section's key is of its heading's source, and one in a quote or a list starts none
      const drawn = element.querySelectorAll(":scope > :is(h1, h2, h3, h4, h5, h6)");
      const at = headingAt(key, headingSources(text));
      // its text has not come yet
      wanted = element.childElementCount ? undefined : key;
      if (key) drawn[at]?.scrollIntoView({ block: "start" });
      else element.scrollTop = 0;
    },
    later(next: string) {
      clearTimeout(timer);
      timer = setTimeout(() => made.now(next), 150);
    },
    dispose() {
      clearTimeout(timer);
      places.dispose();
    },
  };
  return made;
}

/** The adapters this half provides on the client's Workspace. */
export function contributes(link: RuntimeLink) {
  const headings = proxyCommand(link, OutlineOf);
  return [
    provide(Outline, {
      level: "resource",
      mime: ["text/markdown"],
      create: (resource) => ({
        headings: () => resource.memo(`${ID}/outline`, () => headings({ uri: resource.uri })),
      }),
    }),
  ];
}

/** The Format menu: marks around the selection, taken off when it has them already. */
export function formatting(view: () => EditorView): EditorTool[] {
  const around =
    (before: string, after = before) =>
    () => {
      const editor = view();
      const { state } = editor;
      editor.dispatch(
        state.changeByRange(({ from, to }) => {
          const has =
            state.sliceDoc(from - before.length, from) === before &&
            state.sliceDoc(to, to + after.length) === after;
          const shift = has ? -before.length : before.length;
          return {
            changes: has
              ? [
                  { from: from - before.length, to: from },
                  { from: to, to: to + after.length },
                ]
              : [
                  { from, insert: before },
                  { from: to, insert: after },
                ],
            range: EditorSelection.range(from + shift, to + shift),
          };
        }),
        { userEvent: "input", scrollIntoView: true },
      );
      editor.focus();
    };
  const tool = (id: string, english: string, icon: string, run: () => void): EditorTool => ({
    id,
    label: [`tools.${id}`, english],
    icon,
    group: "format",
    menu: "format",
    run,
  });
  return [
    tool("bold", "Bold", "bold", around("**")),
    tool("italic", "Italic", "italic", around("_")),
    tool("code", "Code", "code", around("`")),
    tool("link", "Link", "link", around("[", "](https://)")),
  ];
}

/** A note, or a section of it, as it reads inside another view: its name, which opens it, and its
 * text, drawn anew as its file changes. */
function note(props: MarkdownNoteProps, context: InstanceContext): ClientElement {
  const element = el("div", "flex min-w-0 flex-col gap-1 border-s-2 ps-4");
  const name = el("button", "w-fit text-start text-muted-foreground text-xs hover:underline");
  name.type = "button";
  name.addEventListener("click", (e) => {
    const { uri } = props;
    if (context.open) void context.open(uri, { newTab: e.ctrlKey || e.metaKey });
    else void context.run(OpenResource.id, { uri });
  });
  // an agent's answer may show a note as it is drawn: no picture of another site is loaded for it
  const shown = preview(props.uri, context, undefined, { remote: false });
  element.append(name, shown.element);
  const draw = ({ title, text }: Partial<MarkdownNoteProps>) => {
    name.textContent = title ?? "";
    shown.now(text ?? "");
  };
  draw(props);
  return { element, update: draw, dispose: shown.dispose };
}

export function activate(renderer: ClientRenderer): void {
  renderer.define(MARKDOWN_NOTE, note, ["text", "uri", "title"]);
  renderer.define(
    MARKDOWN_EDITOR,
    (props: MarkdownEditorProps, context) => {
      const text = props.text ?? "";
      const element = el("div", "flex flex-col gap-2");
      element.dataset.markdownEditor = "";
      const bar = el("div", "inline-flex w-fit rounded-md border bg-muted p-0.5");
      bar.setAttribute("role", "tablist");
      const panes = el("div", "sw-fill grid min-h-64 gap-3");
      const source = el("div", "min-w-0 overflow-hidden rounded-md border");
      const shown = preview(props.uri, context, (was, line, done) => {
        const change = was === draft.text ? tick(was, line, done) : undefined;
        const { doc } = editor.view.state;
        const at = change && change.line < doc.lines ? doc.line(change.line + 1) : undefined;
        // as if typed there: sent, saved after the pause, and undone by Undo; never on a line
        // that is not the todo's
        if (change && at?.text === change.of) {
          const from = at.from + change.column;
          editor.view.dispatch({ changes: { from, to: from + 1, insert: change.insert } });
        }
        // drawn at once, so that the next box ticked is of the text as it is now (and one ticked
        // after the text moved on shows it first)
        shown.now(draft.text);
      });
      shown.element.classList.add("overflow-auto", "rounded-md", "border", "px-6", "py-4");
      shown.element.dataset.preview = "";
      panes.append(source, shown.element);
      element.append(bar, panes);

      const draft = draftText(context, "text", text, (t) => {
        editor.setText(t);
        shown.later(t);
      });
      const editor = createCodeEditor(
        source,
        text,
        languageOf(props.uri),
        {
          onChange: (t) => {
            draft.local(t);
            shown.later(t);
          },
          onSave: () => {
            draft.flush();
            context.action("save");
          },
        },
        {
          label: labelOf(props.uri),
          state: context.state,
          tools: (tools) => context.tools?.(tools),
          more: formatting(() => editor.view),
          places: (go) =>
            context.places?.((place) => {
              go(place);
              if (place.section !== undefined) shown.section(place.section);
            }),
          // going to a heading shows it in the preview too
          outline: (o) => {
            const ids = entryIds(o.entries);
            context.outline?.({
              ...o,
              go(id) {
                o.go(id);
                const at = ids.indexOf(id);
                if (at >= 0 && !o.more) shown.heading(at - ids.length);
              },
            });
          },
        },
      );
      shown.now(text);

      const buttons = new Map<Layout, HTMLButtonElement>();
      const labels = (p: MarkdownEditorProps): Record<Layout, string> => ({
        edit: p.editLabel || "Edit",
        split: p.splitLabel || "Split",
        preview: p.previewLabel || "Preview",
      });
      const show = (layout: Layout) => {
        localStorage.setItem(LAYOUT_KEY, layout);
        source.hidden = layout === "preview";
        shown.element.hidden = layout === "edit";
        panes.classList.toggle("md:grid-cols-2", layout === "split");
        for (const [id, b] of buttons) {
          const on = id === layout;
          b.setAttribute("aria-selected", String(on));
          b.className = `rounded-sm px-2.5 py-1 text-xs font-medium ${on ? "bg-background shadow-xs" : "text-muted-foreground hover:text-foreground"}`;
        }
      };
      for (const [id, label] of Object.entries(labels(props)) as [Layout, string][]) {
        const b = el("button", "");
        b.type = "button";
        b.setAttribute("role", "tab");
        b.dataset.layout = id;
        b.textContent = label;
        b.addEventListener("click", () => show(id));
        buttons.set(id, b);
        bar.append(b);
      }
      const saved = localStorage.getItem(LAYOUT_KEY) as Layout | null;
      show(saved && buttons.has(saved) ? saved : "split");

      return {
        element,
        update(next) {
          draft.remote(next.text ?? "");
          for (const [id, label] of Object.entries(labels(next as unknown as MarkdownEditorProps)))
            (buttons.get(id as Layout) as HTMLButtonElement).textContent = label;
        },
        dispose() {
          draft.flush();
          draft.dispose();
          shown.dispose();
          editor.dispose();
        },
      };
    },
    ["text", "uri", "editLabel", "splitLabel", "previewLabel"],
  );
}
