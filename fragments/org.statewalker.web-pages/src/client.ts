// The fragment's client half: an e-book's reading view. A chapter at a time, drawn as the Markdown
// preview draws a text, read with `read-document` as the page's member; a citation opens at its
// chapter. The view's data holds the chapters' titles, never their text.

import {
  type ClientElement,
  type ClientRenderer,
  FoundMarks,
  type FoundText,
  type InstanceContext,
} from "@statewalker/core.sdk/client";
import { createRenderer } from "@statewalker/fragment.markdown/render";
import { ReadDocument } from "@statewalker/system.files/api";
import { EBOOK_READER, type Ebook, type EbookReaderProps } from "./api.js";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) =>
  Object.assign(document.createElement(tag), { className });

const BUTTON =
  "rounded-md border px-3 py-1 text-sm hover:bg-muted disabled:pointer-events-none disabled:opacity-50";

function reader(first: EbookReaderProps, context: InstanceContext): ClientElement {
  let props = first;
  /** What is said of the book; nothing until its data has come. */
  let book: Partial<Ebook> = {};
  const element = el("div", "flex min-w-0 flex-col gap-3");
  element.dataset.ebookReader = "";
  const bar = el("div", "sticky top-0 z-10 flex items-center gap-2 bg-background py-2");
  const [back, on] = [el("button", BUTTON), el("button", BUTTON)];
  const chapters = el(
    "select",
    "h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm md:max-w-md",
  );
  back.type = on.type = "button";
  bar.append(back, chapters, on);
  const text = el("article", "sw-markdown min-w-0 max-w-prose");
  const said = el("p", "text-sm text-muted-foreground");
  said.role = "status";
  element.append(bar, said, text);

  const kept = context.state?.get("chapter");
  /** The key of the chapter shown. */
  let shown = typeof kept === "string" ? kept : undefined;
  let reading = 0;
  // a book's pictures are left out, and nothing in it is loaded or run
  const html = createRenderer(undefined, { remote: false });

  const at = () =>
    Math.max(
      0,
      (book.sections ?? []).findIndex(({ key }) => key === shown),
    );
  const marks = new FoundMarks(text);
  const read = async (toTop: boolean, found?: FoundText) => {
    const { sections = [], labels = {}, problem } = book;
    const chapter = sections[at()];
    bar.hidden = !chapter;
    if (!chapter) {
      text.replaceChildren();
      said.textContent = problem ?? "";
      return;
    }
    shown = chapter.key;
    chapters.selectedIndex = at();
    back.disabled = at() === 0;
    on.disabled = at() === sections.length - 1;
    const mine = ++reading;
    let answer: { markdown: string } | undefined;
    try {
      answer = (await context.run(ReadDocument.id, {
        uri: props.uri,
        section: shown,
      })) as typeof answer;
    } catch {
      // said below
    }
    if (mine !== reading) return;
    said.textContent = answer ? "" : (labels.failed ?? "");
    text.innerHTML = answer ? html(answer.markdown) : "";
    if (toTop) element.scrollIntoView({ block: "start" });
    // the same chapter drawn again (its book was written) keeps its marks
    if (toTop) marks.show(found);
  };
  const go = (key: string | undefined, found?: FoundText) => {
    if (key === undefined || !book.sections?.some((s) => s.key === key)) return;
    shown = key;
    context.state?.changed();
    void read(true, found);
  };
  const step = (by: number) => go(book.sections?.[at() + by]?.key);
  back.addEventListener("click", () => step(-1));
  on.addEventListener("click", () => step(1));
  chapters.addEventListener("change", () => go(book.sections?.[chapters.selectedIndex]?.key));

  const draw = () => {
    book = props.book ? JSON.parse(props.book) : {};
    const { sections = [], labels = {} } = book;
    back.textContent = labels.previous ?? "";
    on.textContent = labels.next ?? "";
    chapters.ariaLabel = labels.chapter ?? "";
    chapters.replaceChildren(
      ...sections.map(
        ({ title, level }) =>
          new Option(
            `${"\u00a0\u00a0".repeat(Math.max(0, level - 1))}${title || (labels.start ?? "")}`,
          ),
      ),
    );
    void read(false);
    context.places?.(sections.length ? ({ section, found }) => go(section, found) : undefined);
  };
  draw();
  const stop = context.state?.keep("chapter", () => shown);
  return {
    element,
    update(next: Partial<EbookReaderProps>) {
      props = { ...props, ...next };
      draw();
    },
    dispose() {
      reading++;
      marks.clear();
      stop?.();
      context.places?.(undefined);
    },
  };
}

export function activate(renderer: ClientRenderer): void {
  renderer.define(EBOOK_READER, reader, ["uri", "book"]);
}
