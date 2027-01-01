// The tools that stand beside or over a document, not in the toolbox above it: those of the hand, a
// strip at the canvas's edge (on a phone a bar at its foot), and the groups a person pulled out,
// each a palette over the document until it is put back (palettes.ts).

import type { EditorTool } from "@statewalker/core.sdk/client";
import { cn, Icon, PointMenu, Toolbar as ToolbarRow } from "@statewalker/core.ui.view-shadcn";
import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { pageTabs } from "./page-tabs.js";
import { groupOf, HAND, kindOf, type PalettePlace, pagePalettes } from "./palettes.js";
import { ToolItem } from "./toolbox.js";
import { pageTools, titleOfTool, useToolsOf } from "./tools.js";
import { useT } from "./workbench.js";

/** How far a tool is pulled before its group comes along. */
const PULL = 14;
/** How far an arrow key moves a palette, and with Shift. */
const STEP = 10;
const LEAP = 50;

const isRtl = (e: Element) => getComputedStyle(e).direction === "rtl";

/** The area of the document in the panel `panelId`, which its palettes stand in. */
const areaOf = (panelId: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-palettes]")].find(
    (e) => e.dataset.palettes === panelId,
  );

/** A point of the screen as a place in `area`. */
function placeIn(area: Element, x: number, y: number): PalettePlace {
  const at = area.getBoundingClientRect();
  return { x: isRtl(area) ? at.right - x : x - at.left, y: y - at.top };
}

/** The kind of the panel's document, and its palettes. */
export function usePalettes(panelId: string, palettes = pagePalettes) {
  const kind = useSyncExternalStore(pageTabs.subscribe, () => kindOf(pageTabs.surfaceOf(panelId)));
  return { kind, places: useSyncExternalStore(palettes.subscribe, () => palettes.of(kind)) };
}

/** What a row of tools hears for its groups to be pulled out of it: a drag of a tool out of the row,
 * and the menu of a tool, which the keyboard opens too. Touch has the menu alone: a finger that
 * moves scrolls. */
export function usePullOut(
  panelId: string,
  tools: readonly EditorTool[],
  palettes = pagePalettes,
): {
  menu: ReactNode;
  onPointerDown(e: PointerEvent<HTMLElement>): void;
  onContextMenu(e: MouseEvent<HTMLElement>): void;
} {
  const t = useT();
  const { kind, places } = usePalettes(panelId, palettes);
  const [menu, setMenu] = useState<{ x: number; y: number; group: string; from?: Element }>();
  const groupAt = (target: EventTarget) => {
    const id = (target as Element).closest<HTMLElement>("[data-fit]")?.dataset.fit;
    const tool = tools.find((i) => i.id === id);
    return tool && groupOf(tool);
  };
  return {
    onPointerDown(e) {
      const group = groupAt(e.target);
      if (!group || e.button !== 0 || e.pointerType === "touch") return;
      const row = e.currentTarget;
      const { left, right, top, bottom } = row.getBoundingClientRect();
      const out = (x: number, y: number) =>
        x < left - PULL || x > right + PULL || y < top - PULL || y > bottom + PULL;
      let pulled = false;
      const move = (m: globalThis.PointerEvent) => {
        const area = areaOf(panelId);
        if (!area || (!pulled && !out(m.clientX, m.clientY))) return;
        // a page in the document would hear the pointer otherwise
        if (!pulled) row.setPointerCapture?.(m.pointerId);
        pulled = true;
        const at = placeIn(area, m.clientX, m.clientY);
        palettes.float(kind, group, { x: at.x - 8, y: at.y - 8 });
      };
      const end = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    },
    onContextMenu(e) {
      const group = groupAt(e.target);
      if (!group || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      const tool = (e.target as Element).closest("[data-fit]") as Element;
      const at = tool.getBoundingClientRect();
      setMenu({
        x: at.left,
        y: at.bottom + 4,
        group,
        // opened by a key, the focus goes along
        ...(tool.contains(document.activeElement) ? { from: tool } : {}),
      });
    },
    menu: menu ? (
      <PointMenu
        label={t("tools.place", "Place of These Tools")}
        at={menu}
        items={[
          {
            label: t("tools.float", "Float These Tools"),
            onSelect: () => {
              const n = Object.keys(places).length;
              palettes.float(kind, menu.group, { x: 24 + 32 * n, y: 24 + 48 * n });
              if (menu.from) focusOn(panelId, `[data-palette="${menu.group}"] [data-palette-grip]`);
            },
          },
          ...(Object.keys(places).length
            ? [
                {
                  label: t("tools.dockAll", "Put All Tools Back"),
                  onSelect: () => palettes.dock(kind),
                },
              ]
            : []),
        ]}
        onClose={() => setMenu(undefined)}
      />
    ) : null,
  };
}

/** The focus, once the page is drawn anew. */
const focusOn = (panelId: string, selector: string) =>
  setTimeout(() => areaOf(panelId)?.parentElement?.querySelector<HTMLElement>(selector)?.focus());

/** The strip of the tools of the hand, at the start of the document's area; `foot`: a phone's, a
 * bar. None for a document without such tools, or while they float. */
export function HandStrip({
  panelId,
  foot,
  tools = pageTools,
  palettes = pagePalettes,
}: {
  panelId: string;
  foot?: boolean;
  tools?: typeof pageTools;
  palettes?: typeof pagePalettes;
}) {
  const t = useT();
  const hand = (useToolsOf(panelId, tools) ?? []).filter((tool) => tool.inHand);
  const { places } = usePalettes(panelId, palettes);
  const { menu, ...pull } = usePullOut(panelId, hand, palettes);
  if (!hand.length || (!foot && places[HAND])) return null;
  return (
    <div
      data-toolbox={panelId}
      data-hand-strip
      className={cn(
        "shrink-0 bg-background p-1",
        foot
          ? "overflow-x-auto border-t [scrollbar-width:none] [&_button]:size-11"
          : "overflow-y-auto border-e [scrollbar-width:none]",
      )}
      {...(foot ? {} : pull)}
    >
      <Group
        tools={hand}
        label={t("tools.hand", "Tools in Hand")}
        orientation={foot ? "horizontal" : "vertical"}
        className={foot ? "w-max flex-nowrap" : ""}
      />
      {menu}
    </div>
  );
}

const Group = (p: {
  tools: readonly EditorTool[];
  label: string;
  orientation?: "horizontal" | "vertical";
  className?: string;
}) => (
  <ToolbarRow
    aria-label={p.label}
    orientation={p.orientation ?? "horizontal"}
    className={cn("gap-0.5", p.className)}
  >
    {p.tools.map((tool, i) => (
      <ToolItem
        key={tool.id}
        tool={tool}
        apart={i > 0 && p.tools[i - 1]?.group !== tool.group}
        down={p.orientation === "vertical"}
      />
    ))}
  </ToolbarRow>
);

/** The palettes of the document in the panel `panelId`: its groups of tools that were pulled out.
 * They go with it when another document comes to the front. */
export function PalettesOf({
  panelId,
  tools = pageTools,
  palettes = pagePalettes,
}: {
  panelId: string;
  tools?: typeof pageTools;
  palettes?: typeof pagePalettes;
}) {
  const own = useToolsOf(panelId, tools) ?? [];
  const { kind, places } = usePalettes(panelId, palettes);
  return Object.entries(places).map(([group, at]) => {
    const of = own.filter((tool) => inBar(tool) && groupOf(tool) === group);
    return of.length ? (
      <Palette
        key={group}
        panelId={panelId}
        group={group}
        tools={of}
        at={at}
        onMove={(to) => palettes.float(kind, group, to)}
        onDock={() => palettes.dock(kind, group)}
      />
    ) : null;
  });
}

/** Whether a tool is drawn by itself, in the toolbox, the strip or a palette; the others are in
 * their menu or in the Properties panel alone. */
export const inBar = (tool: EditorTool): boolean =>
  !tool.menuOnly && tool.value?.type !== "list" && !(tool.value?.type === "text" && !tool.value.is);

function Palette(p: {
  panelId: string;
  group: string;
  tools: readonly EditorTool[];
  at: PalettePlace;
  onMove(to: PalettePlace): void;
  onDock(): void;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const live = useRef(p);
  live.current = p;
  const label = t("tools.floating", "Floating Tools: {names}", {
    names: p.tools
      .slice(0, 3)
      .map((tool) => titleOfTool(tool, t))
      .join(", "),
  });
  /** Within the area, whole where there is room for it. */
  const within = ({ x, y }: PalettePlace): PalettePlace => {
    const area = box.current?.parentElement;
    if (!area?.clientWidth) return { x, y };
    return {
      x: Math.max(0, Math.min(x, area.clientWidth - (box.current?.offsetWidth ?? 0))),
      y: Math.max(0, Math.min(y, area.clientHeight - (box.current?.offsetHeight ?? 0))),
    };
  };
  const [shown, setShown] = useState(p.at);
  const place = useRef(within);
  place.current = within;
  // a smaller window moves it in, and leaves its place as it is kept
  useEffect(() => {
    const fit = () => {
      const to = place.current(live.current.at);
      setShown((was) => (was.x === to.x && was.y === to.y ? was : to));
    };
    fit();
    const area = box.current?.parentElement;
    if (typeof ResizeObserver === "undefined" || !area) return;
    const resize = new ResizeObserver(fit);
    resize.observe(area);
    return () => resize.disconnect();
  }, [p.at]);
  const dock = () => {
    const inside = box.current?.contains(document.activeElement);
    p.onDock();
    const first = p.tools[0]?.id;
    if (!inside || !first) return;
    // the keyboard goes on from where the tools are now
    setTimeout(() =>
      [...document.querySelectorAll<HTMLElement>("[data-toolbox] [data-fit]")]
        .find(
          (e) =>
            e.dataset.fit === first &&
            e.closest<HTMLElement>("[data-toolbox]")?.dataset.toolbox === p.panelId,
        )
        ?.focus(),
    );
  };
  const drag = (e: PointerEvent<HTMLElement>) => {
    const area = box.current?.parentElement;
    if (e.button !== 0 || !area) return;
    const grip = e.currentTarget;
    grip.setPointerCapture?.(e.pointerId);
    const from = placeIn(area, e.clientX, e.clientY);
    const was = shown;
    let last = from;
    const move = (m: globalThis.PointerEvent) => {
      last = placeIn(area, m.clientX, m.clientY);
      live.current.onMove(within({ x: was.x + last.x - from.x, y: was.y + last.y - from.y }));
    };
    const end = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
      grip.removeEventListener("pointercancel", end);
      // dropped where it came from
      if (last.y < 0 || (live.current.group === HAND && last.x < 0)) live.current.onDock();
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
  };
  const byKey = (e: KeyboardEvent<HTMLElement>) => {
    const by = e.shiftKey ? LEAP : STEP;
    const ahead = isRtl(e.currentTarget) ? -by : by;
    const step = {
      ArrowLeft: [-ahead, 0],
      ArrowRight: [ahead, 0],
      ArrowUp: [0, -by],
      ArrowDown: [0, by],
    }[e.key];
    if (!step) return;
    e.preventDefault();
    p.onMove(within({ x: shown.x + (step[0] ?? 0), y: shown.y + (step[1] ?? 0) }));
  };
  const hand = p.group === HAND;
  const move = t("tools.move", "Move These Tools (arrow keys)");
  const back = t("tools.dock", "Put These Tools Back");
  return (
    <section
      ref={box}
      aria-label={label}
      data-palette={p.group}
      data-toolbox={p.panelId}
      style={{ insetInlineStart: shown.x, top: shown.y }}
      className="absolute z-20 flex w-max max-w-full flex-col rounded-md border bg-popover text-popover-foreground shadow-md"
    >
      <div className="flex h-5 items-center border-b pointer-coarse:h-11">
        <button
          type="button"
          data-palette-grip
          aria-label={move}
          title={move}
          className="flex h-full min-w-5 flex-1 cursor-grab touch-none items-center justify-center rounded-ss-md text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
          // the editor keeps the focus
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={drag}
          onKeyDown={byKey}
        >
          <Icon name="grip-vertical" className="size-3.5 rotate-90" />
        </button>
        <button
          type="button"
          aria-label={back}
          title={back}
          className="flex h-full w-5 items-center justify-center rounded-se-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:w-11"
          onMouseDown={(e) => e.preventDefault()}
          onClick={dock}
        >
          <Icon name="x" plain className="size-3.5" />
        </button>
      </div>
      <div className="p-1">
        <Group
          tools={p.tools}
          label={label}
          // the tools of the hand in two columns, as drawing programs have them
          className={hand ? "grid w-max grid-cols-2" : "max-w-72"}
        />
      </div>
    </section>
  );
}

/** A document's view with the tools at its edge and over it. */
export const DocumentArea = ({ panelId, children }: { panelId: string; children: ReactNode }) => (
  <div data-palettes={panelId} className="relative flex min-h-0 flex-1">
    <HandStrip panelId={panelId} />
    {children}
    <PalettesOf panelId={panelId} />
  </div>
);
