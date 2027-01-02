// The pages of the document worked in, in the Outline view: a thumbnail each, as many beside one
// another as fit. Only those in sight are there, and each is drawn by the document's own viewer
// once it stays in sight, so that scrolling past a thousand pages asks for none of them.

import { type DocumentPages, PAGE_THUMBNAIL } from "@statewalker/core.sdk/client";
import { cn } from "@statewalker/core.ui.view-shadcn";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

/** What a thumbnail has around it: its number under it, and the space between two. */
const LABEL = 24;
const GAP = 12;
/** How long one is in sight before it is drawn (ms). */
const STAYS = 80;
/** How far out of sight the next ones are made (px). */
const AHEAD = 200;

/** The rows of `sizes`, `columns` in each: where each starts, and after them where the last ends. */
export function rowsOf(sizes: DocumentPages["sizes"], columns: number): number[] {
  const starts = [0];
  for (let i = 0; i < sizes.length; i += columns) {
    const height = Math.max(...sizes.slice(i, i + columns).map((s) => s.height));
    starts.push((starts.at(-1) ?? 0) + height + LABEL + GAP);
  }
  return starts;
}

/** The rows of `starts` in sight between `top` and `bottom`: the first, and the one after the last. */
export function rowsIn(starts: readonly number[], top: number, bottom: number): [number, number] {
  const rows = starts.length - 1;
  const first = starts.findIndex((_, row) => (starts[row + 1] ?? Number.POSITIVE_INFINITY) > top);
  const after = starts.findIndex((start) => start >= bottom);
  return [Math.min(Math.max(first, 0), rows), after < 0 ? rows : Math.min(after, rows)];
}

function Thumbnail({ page, pages }: { page: number; pages: DocumentPages }) {
  const host = useRef<HTMLSpanElement>(null);
  const { draw } = pages;
  const { width = 0, height = 0 } = pages.sizes[page - 1] ?? {};
  useEffect(() => {
    let drawn: (() => void) | undefined;
    const timer = setTimeout(() => {
      if (host.current) drawn = draw(page, host.current);
    }, STAYS);
    return () => {
      clearTimeout(timer);
      drawn?.();
    };
  }, [draw, page]);
  return (
    <span
      ref={host}
      aria-hidden
      className="pointer-events-none relative block"
      style={{ width, height }}
    />
  );
}

/** The box `scroller` shows: how wide it is, and what of it is in sight. */
function useSight(scroller: RefObject<HTMLElement | null>) {
  const [sight, setSight] = useState({ width: 0, top: 0, height: 0 });
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const read = () => {
      const { clientWidth: width, scrollTop: top, clientHeight: height } = element;
      // one behind another tab has no size: it stays as it was
      if (!width) return;
      setSight((s) =>
        s.width === width && s.top === top && s.height === height ? s : { width, top, height },
      );
    };
    read();
    const sizes = new ResizeObserver(read);
    sizes.observe(element);
    element.addEventListener("scroll", read, { passive: true });
    return () => {
      sizes.disconnect();
      element.removeEventListener("scroll", read);
    };
  }, [scroller]);
  return sight;
}

/** `onGo`: shows a page (from 1). */
export function OutlinePages({ pages, onGo }: { pages: DocumentPages; onGo(page: number): void }) {
  const scroller = useRef<HTMLElement>(null);
  const { width, top, height } = useSight(scroller);
  const { sizes, active } = pages;
  const columns = Math.max(1, Math.floor((width + GAP) / (PAGE_THUMBNAIL.width + GAP)));
  const starts = useMemo(() => rowsOf(sizes, columns), [sizes, columns]);
  const [first, after] = height ? rowsIn(starts, top - AHEAD, top + height + AHEAD) : [0, 0];
  // the page being read is kept in sight
  useEffect(() => {
    const element = scroller.current;
    if (!element || !active || !width) return;
    const row = Math.floor((active - 1) / columns);
    const [start = 0, end = 0] = [starts[row], starts[row + 1]];
    if (start < element.scrollTop) element.scrollTop = start;
    else if (end > element.scrollTop + element.clientHeight)
      element.scrollTop = Math.min(start, end - element.clientHeight);
  }, [active, columns, starts, width]);
  return (
    <nav
      ref={scroller}
      aria-label={pages.title}
      data-outline-pages
      className="min-h-0 flex-1 overflow-y-auto"
    >
      <div className="relative" style={{ height: starts.at(-1) }}>
        {Array.from({ length: after - first }, (_, i) => first + i).map((row) => (
          <div
            key={row}
            className="absolute inset-x-0 grid justify-items-center"
            style={{ top: starts[row], gridTemplateColumns: `repeat(${columns}, 1fr)` }}
          >
            {sizes.slice(row * columns, (row + 1) * columns).map((_, i) => {
              const page = row * columns + i + 1;
              return (
                <button
                  key={page}
                  type="button"
                  aria-label={`${pages.item} ${page}`}
                  aria-current={page === active ? "page" : undefined}
                  onClick={() => onGo(page)}
                  className="group flex flex-col items-center gap-1 self-end pt-1 text-xs text-muted-foreground outline-none"
                >
                  <span
                    className={cn(
                      "overflow-hidden rounded-sm border bg-white group-hover:border-primary group-focus-visible:ring-2 group-focus-visible:ring-ring",
                      page === active && "ring-2 ring-primary",
                    )}
                  >
                    <Thumbnail page={page} pages={pages} />
                  </span>
                  <span className={cn("leading-4", page === active && "text-foreground")}>
                    {page}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}
