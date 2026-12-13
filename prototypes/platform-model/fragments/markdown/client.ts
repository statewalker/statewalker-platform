// The markdown fragment's client half: `MarkdownEditor`, the source in CodeMirror (src/a2ui/
// code-editor.ts) beside its preview, live with what is typed (marked, ./render.ts: raw HTML shown
// as text, only safe links). Three layouts, Edit, Split and Preview, the person's choice, kept by
// this browser. The text is the view object's draft field, shared by every connection; Mod-S
// runs `save`. In the preview, a link to another file opens it (files/open), an image next to the
// document is read through the runtime, and a link to a heading scrolls to it.
// Source: statewalker-platform apps/files fragments/markdown/client (the editor, the preview).

import { type ClientRenderer, draftText, type InstanceContext } from "../../src/a2ui/client.ts";
import { createCodeEditor, languageOf } from "../../src/a2ui/code-editor.ts";
import { OpenResource } from "../explorer/api.ts";
import { FileContent } from "../files/api.ts";
import { MARKDOWN_EDITOR, type MarkdownEditorProps } from "./api.ts";
import { createRenderer } from "./render.ts";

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

/** The preview of `uri`'s Markdown: rendered after a pause in typing, its files through the
 * runtime. */
function preview(uri: string, context: InstanceContext) {
  const element = el("div", "sw-markdown min-w-0 overflow-auto rounded-md border px-6 py-4");
  element.dataset.preview = "";
  const render = createRenderer(uri);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const now = (text: string) => {
    element.innerHTML = render(text);
    for (const h of element.querySelectorAll("h1, h2, h3, h4, h5, h6"))
      h.id = slug(h.textContent ?? "");
    for (const img of element.querySelectorAll<HTMLImageElement>("img[data-file-src]")) {
      const src = img.dataset.fileSrc ?? "";
      const type = IMAGE_TYPES[src.split(".").pop()?.toLowerCase() ?? ""] ?? "image/png";
      void context
        .runtime("call", src, FileContent.id, "base64")
        .then((b64) => {
          if (b64) img.src = `data:${type};base64,${b64}`;
        })
        .catch(() => undefined);
    }
  };
  element.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) return;
    if (a.dataset.fileUri) {
      e.preventDefault();
      void context.runtime("run", OpenResource.id, { uri: a.dataset.fileUri });
    } else if (a.getAttribute("href")?.startsWith("#")) {
      e.preventDefault();
      element
        .querySelector(`[id="${CSS.escape(decodeURIComponent(a.hash.slice(1)))}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
  return {
    element,
    now,
    later(text: string) {
      clearTimeout(timer);
      timer = setTimeout(() => now(text), 150);
    },
    dispose: () => clearTimeout(timer),
  };
}

export function activate(renderer: ClientRenderer): void {
  renderer.define(
    MARKDOWN_EDITOR,
    (props: MarkdownEditorProps, context) => {
      const text = props.text ?? "";
      const element = el("div", "flex flex-col gap-2");
      element.dataset.markdownEditor = "";
      const bar = el("div", "inline-flex w-fit rounded-md border bg-muted p-0.5");
      bar.setAttribute("role", "tablist");
      const panes = el("div", "grid h-[calc(100dvh-15rem)] min-h-64 gap-3");
      const source = el("div", "min-w-0 overflow-hidden rounded-md border");
      const shown = preview(props.uri, context);
      panes.append(source, shown.element);
      element.append(bar, panes);

      const draft = draftText(context, "text", text, (t) => {
        editor.setText(t);
        shown.later(t);
      });
      const editor = createCodeEditor(source, text, languageOf(props.uri), {
        onChange: (t) => {
          draft.local(t);
          shown.later(t);
        },
        onSave: () => {
          draft.flush();
          context.action("save");
        },
      });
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
