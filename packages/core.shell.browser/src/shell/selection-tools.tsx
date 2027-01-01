// The tools beside what is selected in a document (`EditorTool.atSelection`, core.sdk/client's
// `SelectionPlace`). In a text nothing appears over the words: a handle in the margin before the
// paragraph opens its tools on a click, or Alt+F10, and they stand clear of the paragraph. On a
// canvas they stand beside the shape while it is selected.

import type { EditorTool, SelectionPlace } from "@statewalker/core.sdk/client";
import { Icon, SameScope, Toolbar as ToolbarRow } from "@statewalker/core.ui.view-shadcn";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { pageSelections } from "./selections.js";
import { ToolItem } from "./toolbox.js";
import { pageTools, useToolsOf } from "./tools.js";
import { useT } from "./workbench.js";

/** The handle's width, and the room between what is selected and its tools. */
const HANDLE = 20;
const GAP = 6;

interface Seen {
  at: DOMRect;
  within: DOMRect;
}

/** Where `place` is now, measured again as the page scrolls; undefined while it is out of sight. */
function useSeen(place: SelectionPlace | undefined, open: unknown): Seen | undefined {
  const [seen, setSeen] = useState<Seen>();
  useEffect(() => {
    if (!place) return setSeen(undefined);
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      // an editor may tell it in the middle of a change, when it can't be measured
      frame = requestAnimationFrame(() => {
        const at = place.rect();
        const within = place.within.getBoundingClientRect();
        const inSight = at && within.width && at.bottom > within.top && at.top < within.bottom;
        setSeen(inSight ? { at, within } : undefined);
      });
    };
    measure();
    document.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    resize?.observe(place.within);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      resize?.disconnect();
    };
    // measured anew as its tools open
  }, [place, open]);
  return seen;
}

/** Where a box of `height` and `width` stands clear of `at`: under it or over it, as there is room,
 * and within the view. */
export function beside(
  { at, within }: Seen,
  { width, height }: { width: number; height: number },
  first: "under" | "over",
): { left: number; top: number } {
  const under = at.bottom + GAP;
  const over = at.top - GAP - height;
  const fits = { under: under + height <= within.bottom, over: over >= within.top };
  const other = first === "under" ? "over" : "under";
  const side = fits[first] ? first : fits[other] ? other : undefined;
  return {
    left: Math.max(within.left + 2, Math.min(at.left, within.right - width - 2)),
    // as tall as the view: at its foot
    top: side === "under" ? under : side === "over" ? over : within.bottom - height - 2,
  };
}

/** The handle or the strip of the document in the panel `panelId`. */
export function SelectionTools({
  panelId,
  fixed,
  tools = pageTools,
  places = pageSelections,
}: {
  panelId: string;
  /** On a phone: nothing stands at a shape, its tools are in the bar under it. */
  fixed?: boolean;
  tools?: typeof pageTools;
  places?: typeof pageSelections;
}) {
  const t = useT();
  const place = useSyncExternalStore(places.subscribe, () => places.of(panelId));
  const own = (useToolsOf(panelId, tools) ?? []).filter((tool) => tool.atSelection);
  const some = own.length > 0;
  const [open, setOpen] = useState<"pointer" | "keyboard">();
  const seen = useSeen(some ? place : undefined, open);
  const box = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const used = useRef<HTMLElement>(undefined);
  const live = useRef(place);
  live.current = place;
  const close = useCallback((back: boolean) => {
    setOpen(undefined);
    if (back) live.current?.focus();
  }, []);
  const text = place?.kind === "text";
  const shown = !!seen && (!text || !!open);
  // the keyboard's way in, and out
  useEffect(() => {
    if (!some || !place) return;
    const key = (e: KeyboardEvent) => {
      const inside = e.target instanceof Node && box.current?.contains(e.target);
      if (e.key === "F10" && e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        if (tools.current()?.panelId !== panelId) return;
        if (text) setOpen("keyboard");
        else focusFirst(box);
      } else if (e.key === "Escape" && (inside || (text && open))) close(true);
      else {
        // typed on: the tools are not wanted any more
        if (!inside && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) setOpen(undefined);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [some, place, text, open, tools, panelId, close]);
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!box.current?.contains(at) && !handle.current?.contains(at)) setOpen(undefined);
    };
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
  }, [open]);
  useEffect(() => {
    if (open === "keyboard" && shown) focusFirst(box);
  }, [open, shown]);
  if (!seen || !place || (fixed && !text)) return null;
  const { at, within } = seen;
  const rtl = getComputedStyle(place.within).direction === "rtl";
  const left = rtl
    ? Math.min(at.right, within.right - HANDLE)
    : Math.max(at.left - HANDLE, within.left);
  // at the paragraph's first line, or at the top of what is in sight of it
  const top = Math.max(at.top, within.top);
  const label = t("tools.ofParagraph", "Paragraph Tools");
  return createPortal(
    <SameScope>
      {text && top + 20 < within.bottom ? (
        <button
          ref={handle}
          type="button"
          tabIndex={-1}
          data-selection-handle={panelId}
          aria-label={label}
          aria-expanded={!!open}
          title={`${label} (Alt+F10)`}
          style={{ left, top, width: HANDLE }}
          className="fixed z-10 flex h-6 items-center justify-center rounded-sm text-muted-foreground opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100 aria-expanded:bg-muted aria-expanded:opacity-100"
          // the editor keeps the focus, and its selection
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen(open ? undefined : "pointer")}
        >
          <Icon name="grip-vertical" className="size-4" />
        </button>
      ) : null}
      {shown ? (
        <Strip
          key={text ? "text" : "shape"}
          box={box}
          onFocus={(tool) => {
            used.current = tool;
          }}
          seen={seen}
          first={text ? "under" : "over"}
          label={text ? label : t("tools.ofSelection", "Selection Tools")}
          tools={own}
          // a switch may be wanted with others; what was done once is done
          done={(tool) => {
            // the arrow keys go through the choices of a value, each one is set at once
            const byArrows = !!tool.value && open === "keyboard";
            if (text && tool.pressed === undefined && !byArrows) close(!!tool.value);
            else if (open === "keyboard") keepFocus(box, used.current);
          }}
        />
      ) : null}
    </SameScope>,
    document.body,
  );
}

const focusFirst = (box: RefObject<HTMLElement | null>) =>
  box.current?.querySelector<HTMLElement>("button:enabled, select:enabled")?.focus();

/** The tool used by keyboard keeps the focus, though the editor takes it as it carries the tool out:
 * the next key is for the tools too. */
function keepFocus(box: RefObject<HTMLElement | null>, used: HTMLElement | undefined) {
  const back = () => {
    if (used?.isConnected && !box.current?.contains(document.activeElement)) used.focus();
  };
  requestAnimationFrame(() => requestAnimationFrame(back));
}

/** The tools themselves, in a row that wraps. */
function Strip(p: {
  box: RefObject<HTMLDivElement | null>;
  seen: Seen;
  first: "under" | "over";
  label: string;
  tools: readonly EditorTool[];
  onFocus(tool: HTMLElement): void;
  done(tool: EditorTool): void;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  // its height depends on how its tools wrap
  useLayoutEffect(() => {
    const { offsetWidth: width = 0, offsetHeight: height = 0 } = p.box.current ?? {};
    setSize((was) => (was.width === width && was.height === height ? was : { width, height }));
  });
  return (
    <div
      ref={p.box}
      data-selection-tools
      onFocus={(e) => p.onFocus(e.target)}
      style={{
        ...beside(p.seen, size, p.first),
        maxWidth: `min(20rem, ${p.seen.within.width - 4}px)`,
      }}
      className="fixed z-40 w-max rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <ToolbarRow aria-label={p.label} className="gap-0.5">
        {p.tools.map((tool, i) => (
          <ToolItem
            key={tool.id}
            tool={tool}
            apart={i > 0 && p.tools[i - 1]?.group !== tool.group}
            done={p.done}
          />
        ))}
      </ToolbarRow>
    </div>
  );
}
