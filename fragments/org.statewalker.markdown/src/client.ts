// The markdown fragment's client half: `MarkdownEditor`, the source in CodeMirror
// (@statewalker/system.files/code-editor) beside its preview, live with what is typed (marked, ./render.ts: raw HTML shown
// as text, only safe links). Three layouts, Edit, Split and Preview, chosen in the page's toolbox
// and View menu, kept by this browser. The preview runs the text's live cells where the page can
// (@statewalker/system.files/cells). The text is the view object's draft field, shared by every connection; Mod-S
// runs `save`. In the preview, a link to another file opens it (system.files/open), an image next to the
// document is read through the runtime, a link to a heading scrolls to it, and a todo's box ticks
// the line it came from (./tasks.ts), as typing there would.
// Source: statewalker-platform apps/files fragments/org.statewalker.markdown/client (the editor, the preview).
//
// On the client's Workspace (statewalker/statewalker-root#739) it provides `Outline`, the same
// token as the runtime's, over the runtime's read command `OutlineOf`; memoized per resource, so
// it recomputes when the runtime reports the note changed.

import { keymap } from "@codemirror/view";
import { provide, proxyCommand, type RuntimeLink } from "@statewalker/core.sdk";
import {
  type ClientElement,
  type ClientRenderer,
  draftText,
  type EditorTool,
  FoundMarks,
  type FoundText,
  type InstanceContext,
  type OutlineEntry,
  rangeBetween,
} from "@statewalker/core.sdk/client";
import { headingAt, placeAt } from "@statewalker/system.files/addresses";
import { MARKDOWN_EDITOR_SETTING, OpenResource } from "@statewalker/system.files/api";
import { breakpointGutter, toggleBreakpointAt } from "@statewalker/system.files/breakpoint-gutter";
import { cellsDrawer } from "@statewalker/system.files/cells";
import {
  baselineOf,
  createCodeEditor,
  labelOf,
  languageOf,
} from "@statewalker/system.files/code-editor";
import { provideDiagrams } from "@statewalker/system.files/diagrams";
import { SetSetting } from "@statewalker/system.workbench/api";
import {
  ID,
  MARKDOWN_EDITOR,
  MARKDOWN_NOTE,
  type MarkdownEditorProps,
  type MarkdownNoteProps,
  Outline,
  OutlineOf,
  PAGE_SLOT,
} from "./api.js";
import { drawDiagrams } from "./diagrams.js";
import { formatting, formattingKeys } from "./formatting.js";
import { linking } from "./linking.js";
import { createRenderer, headingSources, placesOf } from "./render.js";
import { tick, todoLines } from "./tasks.js";

type Layout = "edit" | "split" | "preview";
const LAYOUTS: readonly (readonly [Layout, icon: string])[] = [
  ["edit", "pencil"],
  ["split", "columns-2"],
  ["preview", "eye"],
];
const layoutsOf = (p: MarkdownEditorProps): Record<Layout, string> => ({
  edit: p.editLabel || "Edit",
  split: p.splitLabel || "Split",
  preview: p.previewLabel || "Preview",
});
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
  { remote, cells }: { remote?: boolean; cells?: "ask" | "run" } = {},
) {
  const element = el("div", "sw-markdown min-w-0");
  /** Where its cells run: beside it, in the page. */
  const host = el("div", "sw-markdown contents");
  const live = cells && cellsDrawer()?.({ ask: cells === "ask", host });
  const render = createRenderer(uri, {
    embeds: !!context.embed,
    remote,
    cells: !!live,
    diagrams: true,
  });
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
  const tickable = (text: string) => {
    if (!onTick) return;
    const lines = todoLines(text);
    const drawn = boxes();
    if (lines.length !== drawn.length) return;
    drawn.forEach((box, i) => {
      const line = lines[i];
      if (line === undefined) return;
      box.disabled = false;
      // as the text has it: one ticked on a text that moved on is as it was
      box.checked = box.defaultChecked;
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
      box.onchange = () => onTick(text, line, box.checked);
    });
  };
  /** What each part drawn was made of, in the order of `element`'s children. */
  let parts: string[] = [];
  /** Draws `html`, the parts that are the same staying as they are: a picture, a cell's frame or a
   * view would load again. */
  const draw = (html: string) => {
    const made = document.createElement("template");
    made.innerHTML = html;
    const fresh = [...made.content.childNodes];
    const next = fresh.map((n) => (n instanceof Element ? n.outerHTML : (n.textContent ?? "")));
    const least = Math.min(next.length, parts.length);
    let start = 0;
    while (start < least && next[start] === parts[start]) start++;
    let end = 0;
    while (end < least - start && next.at(-1 - end) === parts.at(-1 - end)) end++;
    const old = [...element.childNodes];
    const after = old[old.length - end] ?? null;
    for (const node of old.slice(start, old.length - end)) node.remove();
    for (const node of fresh.slice(start, fresh.length - end)) element.insertBefore(node, after);
    parts = next;
  };
  const now = (text: string) => {
    clearTimeout(timer);
    // drawn anew: the box just ticked by keyboard keeps the focus
    const focused = boxes().indexOf(document.activeElement as HTMLInputElement);
    draw(render(text));
    tickable(text);
    places.drawn(element);
    void drawDiagrams(own("[data-diagram]"));
    live?.show(text, [...element.querySelectorAll<HTMLElement>(":scope > [data-cell]")]);
    if (focused >= 0) boxes()[focused]?.focus();
    for (const h of own(HEADINGS)) h.id = slug(h.textContent ?? "");
    for (const img of own<HTMLImageElement>("img[data-file-src]:not([src])")) {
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
      const { fileUri: uri, fileSection: section } = a.dataset;
      // in the preview's own tab, or in a new one, as a browser's links do
      if (context.open)
        void context.open(uri, {
          newTab: e.ctrlKey || e.metaKey,
          ...(section ? { place: placeAt(section) } : {}),
        });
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
  let wanted: { key: string; found?: FoundText } | undefined;
  const marks = new FoundMarks(element);
  const made = {
    element,
    host,
    now(next: string) {
      text = next;
      now(text);
      if (wanted) made.section(wanted.key, wanted.found);
    },
    /** Shows its heading `at`, counted from the last one. */
    heading(at: number) {
      own(HEADINGS).at(at)?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    /** Shows the heading of the section `key`; the top for what is before the first. What was found
     * in the section is marked. */
    section(key: string, found?: FoundText) {
      // a section's key is of its heading's source, and one in a quote or a list starts none
      const sections = () => element.querySelectorAll(":scope > :is(h1, h2, h3, h4, h5, h6)");
      const place = () => (key ? headingAt(key, headingSources(text)) : -1);
      // its text has not come yet
      wanted = element.childElementCount ? undefined : { key, ...(found ? { found } : {}) };
      const heading = sections()[place()];
      if (key) heading?.scrollIntoView({ block: "start" });
      else element.scrollTop = 0;
      marks.show(found, () => {
        // where it is now: headings may come above it. A section that is no more marks nothing
        const at = place();
        if (key && at < 0) return document.createRange();
        return rangeBetween(element, sections()[at], sections()[at + 1]);
      });
    },
    later(next: string) {
      clearTimeout(timer);
      timer = setTimeout(() => made.now(next), 150);
    },
    dispose() {
      clearTimeout(timer);
      marks.clear();
      places.dispose();
      live?.dispose();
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

/** Why a slot shows none of what was asked for, for good. */
const NOT_SHOWN = new Set(["empty", "unknown", "refused", "failed"]);

export function activate(renderer: ClientRenderer): void {
  provideDiagrams(drawDiagrams);
  renderer.define(MARKDOWN_NOTE, note, ["text", "uri", "title"]);
  renderer.define(
    MARKDOWN_EDITOR,
    (props: MarkdownEditorProps, context) => {
      const text = props.text ?? "";
      let { base, rich } = props;
      let first = props.first === "yes";
      const element = el("div", "flex flex-col gap-2");
      element.dataset.markdownEditor = "";
      const panes = el("div", "sw-fill grid min-h-64");
      panes.dataset.oneDocument = "";
      const source = el("div", "min-w-0 overflow-hidden");
      const shown = preview(
        props.uri,
        context,
        (was, line, done) => {
          const change =
            was.replace(/\r\n?/g, "\n") === draft.text ? tick(was, line, done) : undefined;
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
        },
        { cells: props.cells === "run" ? "run" : "ask" },
      );
      shown.element.classList.add("overflow-auto", "px-6", "py-4");
      shown.element.dataset.preview = "";
      panes.append(source, shown.element);
      // a note that is a page of its project's site is seen as that page, its cells run there
      const paged = props.page === "yes" && !!context.embed;
      const page = el("div", "min-h-64 min-w-0 overflow-hidden [container-type:size]");
      const stopPage = paged ? context.embed?.(page, PAGE_SLOT) : undefined;
      if (paged) panes.append(page);
      /** What stands beside the text. */
      let beside = paged ? page : shown.element;
      if (paged) shown.element.hidden = true;
      // a reader who is refused the page (its output is hidden from them) has the preview
      const closed = new MutationObserver(() => {
        const why = page.querySelector<HTMLElement>("[data-closed]")?.dataset.closed;
        beside = why && NOT_SHOWN.has(why) ? shown.element : page;
        (beside === page ? shown.element : page).hidden = true;
        show(layout);
      });
      if (paged)
        closed.observe(page, {
          attributes: true,
          attributeFilter: ["data-closed"],
          subtree: true,
          childList: true,
        });
      const breakpoint: EditorTool[] = paged
        ? [
            {
              id: "breakpoint",
              label: ["tools.breakpoint", "Toggle Breakpoint"],
              group: "debug",
              menu: "run",
              menuOnly: true,
              key: "F9",
              run: () => toggleBreakpointAt(editor.view, props.uri),
            },
          ]
        : [];
      element.append(panes, shown.host);

      const draft = draftText(context, "text", text, (t) => {
        editor.setText(t);
        shown.later(t);
      });
      let labels = layoutsOf(props);
      const saved = localStorage.getItem(LAYOUT_KEY) as Layout | null;
      // a phone has no room for both: the text is read first
      const narrow = globalThis.matchMedia?.("(max-width: 767px)").matches;
      let layout: Layout = saved && saved in labels ? saved : narrow ? "preview" : "split";
      /** The editor's own tools, and with them the layouts: which one is on changes with neither. */
      let told: readonly EditorTool[] = [];
      const tell = () =>
        context.tools?.([
          ...told,
          ...breakpoint,
          ...LAYOUTS.map(
            ([id, icon]): EditorTool => ({
              id: `layout-${id}`,
              label: labels[id],
              icon,
              group: "layout",
              menu: "view",
              pressed: layout === id,
              run: () => show(id),
            }),
          ),
          ...(rich
            ? [
                {
                  id: "rich-text",
                  label: ["tools.rich-text", "Rich Text"],
                  icon: "text-cursor-input",
                  group: "layout",
                  menu: "view",
                  run: () => {
                    draft.flush();
                    void context.run(OpenResource.id, { uri: props.uri, editor: rich });
                  },
                } satisfies EditorTool,
                {
                  id: "default-editor",
                  label: ["tools.default-editor", "Default Markdown Editor"],
                  group: "layout",
                  menu: "view",
                  menuOnly: true,
                  pressed: first,
                  run: () =>
                    void context.run(SetSetting.id, {
                      key: MARKDOWN_EDITOR_SETTING,
                      value: `${ID}/editor`,
                    }),
                } satisfies EditorTool,
              ]
            : []),
        ]);
      const show = (to: Layout) => {
        layout = to;
        localStorage.setItem(LAYOUT_KEY, to);
        source.hidden = to === "preview";
        beside.hidden = to === "edit";
        panes.classList.toggle("md:grid-cols-2", to === "split");
        // a line between the text and its preview
        for (const line of ["max-md:border-t", "md:border-s"])
          beside.classList.toggle(line, to === "split");
        tell();
      };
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
            draft.sent(() => context.action("save"));
          },
        },
        {
          label: labelOf(props.uri),
          readOnly: context.reading,
          baseline: baselineOf(context, props.uri),
          state: context.state,
          extensions: [
            formattingKeys,
            linking(props.uri, context),
            ...(paged
              ? [
                  breakpointGutter(props.uri),
                  keymap.of([
                    {
                      key: "F9",
                      run(view) {
                        toggleBreakpointAt(view, props.uri);
                        return true;
                      },
                    },
                  ]),
                ]
              : []),
          ],
          tools: (tools) => {
            told = tools;
            tell();
          },
          more: formatting(() => editor.view),
          selection: (place) => context.selection?.(place),
          places: (go) =>
            context.places?.((place) => {
              go(place);
              if (place.section !== undefined) shown.section(place.section, place.found);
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

      show(layout);

      return {
        element,
        update(next) {
          draft.remote(next.text ?? "");
          if (next.base !== base) editor.rebase();
          base = next.base;
          rich = next.rich;
          first = next.first === "yes";
          labels = layoutsOf(next as unknown as MarkdownEditorProps);
          tell();
        },
        dispose() {
          draft.flush();
          draft.dispose();
          shown.dispose();
          closed.disconnect();
          stopPage?.();
          editor.dispose();
        },
      };
    },
    [
      "text",
      "uri",
      "editLabel",
      "splitLabel",
      "previewLabel",
      "cells",
      "base",
      "page",
      "rich",
      "first",
    ],
  );
}
