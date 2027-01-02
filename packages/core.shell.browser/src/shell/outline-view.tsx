// The Outline view: the parts of the document worked in, as the kit's tree. It follows the editor
// in front and its cursor; choosing an entry goes there. The workbench's `outline` view has no
// data: what an editor shows, unsaved typing included, only its page knows (outlines.ts). A document
// with pages has them in a section of their own, by their thumbnails.

import type { DocumentOutline, OutlineEntry } from "@statewalker/core.sdk/client";
import {
  cn,
  Icon,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemContent,
} from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { OutlinePages } from "./outline-pages.js";
import { type Outlines, pageOutlines } from "./outlines.js";
import { useT } from "./workbench.js";

/** Each entry's parents, outermost first. */
function parentsOf(entries: readonly OutlineEntry[]) {
  const parents = new Map<string, readonly string[]>();
  const walk = (list: readonly OutlineEntry[], above: readonly string[]) => {
    for (const e of list) {
      parents.set(e.id, above);
      if (e.children?.length) walk(e.children, [...above, e.id]);
    }
  };
  walk(entries, []);
  return parents;
}

/** What can be done with an entry's part, where its editor can. */
function Acts({ entry, of }: { entry: OutlineEntry; of: DocumentOutline }) {
  const t = useT();
  const { id, label, hidden = false, locked = false } = entry;
  const act = (icon: string, title: string, run: () => void, pressed?: boolean) => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={title}
      aria-pressed={pressed}
      title={title}
      // seen on the row pointed at or chosen; what is out of the ordinary always
      className="flex size-5 items-center justify-center rounded-sm opacity-0 hover:bg-accent group-hover/part:opacity-100 group-data-[active]/part:opacity-100 aria-pressed:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
      onClick={(e) => {
        // the row would be gone to
        e.stopPropagation();
        run();
      }}
    >
      <Icon name={icon} className="size-3.5" />
    </button>
  );
  const { move, lock, hide } = of;
  return (
    <span className="ms-auto flex shrink-0 items-center text-muted-foreground">
      {move ? act("arrow-up", t("outline.up", "Move Up"), () => move(id, "up")) : null}
      {move ? act("arrow-down", t("outline.down", "Move Down"), () => move(id, "down")) : null}
      {lock
        ? act(
            "lock",
            t("outline.lock", "Lock {name}", { name: label }),
            () => lock(id, !locked),
            locked,
          )
        : null}
      {hide
        ? act(
            hidden ? "eye-off" : "eye",
            t("outline.hide", "Hide {name}", { name: label }),
            () => hide(id, !hidden),
            hidden,
          )
        : null}
    </span>
  );
}

function Entry({ entry, of }: { entry: OutlineEntry; of: DocumentOutline }) {
  return (
    <TreeItem value={entry.id}>
      <TreeItemContent
        className={cn("group/part", entry.hidden && "text-muted-foreground")}
        data-active={of.active === entry.id || undefined}
      >
        <span className="min-w-0 truncate" dir="auto" title={entry.label}>
          {entry.label}
        </span>
        {entry.kind ? (
          <span className="ms-auto shrink-0 ps-2 text-xs font-normal text-muted-foreground">
            {entry.kind}
          </span>
        ) : null}
        {of.hide || of.lock || of.move ? <Acts entry={entry} of={of} /> : null}
      </TreeItemContent>
      {entry.children?.length ? (
        <TreeGroup>
          {entry.children.map((c) => (
            <Entry key={c.id} entry={c} of={of} />
          ))}
        </TreeGroup>
      ) : null}
    </TreeItem>
  );
}

/** The sections the person folded, in every document; kept in this browser. */
const FOLDED = "statewalker.outline-folded";
function useFolded() {
  const [folded, setFolded] = useState<readonly string[]>(() => {
    try {
      const kept: unknown = JSON.parse(localStorage.getItem(FOLDED) ?? "[]");
      return Array.isArray(kept) ? kept.map(String) : [];
    } catch {
      return [];
    }
  });
  const toggle = (id: string) => {
    const next = folded.includes(id) ? folded.filter((f) => f !== id) : [...folded, id];
    setFolded(next);
    try {
      localStorage.setItem(FOLDED, JSON.stringify(next));
    } catch {
      // storage refused: kept while the view is drawn
    }
  };
  return { folded, toggle };
}

/** A section under its title, which folds it. */
function Section(p: {
  title: string;
  count?: number;
  open: boolean;
  toggle(): void;
  className: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("flex min-h-0 flex-col", p.open ? p.className : "shrink-0")}>
      <button
        type="button"
        aria-expanded={p.open}
        onClick={p.toggle}
        className="flex shrink-0 items-center gap-1 rounded-row py-1 text-start text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon
          name={p.open ? "chevron-down" : "chevron-right"}
          plain
          className={cn("size-3.5", !p.open && "rtl:rotate-180")}
        />
        {p.title}
        {p.count === undefined ? null : <span className="ms-auto font-normal">{p.count}</span>}
      </button>
      {p.open ? p.children : null}
    </section>
  );
}

/** The registry's component: this page's outlines. */
export const Outline = () => <OutlineView />;

export function OutlineView({ outlines = pageOutlines }: { outlines?: Outlines }) {
  const t = useT();
  const shown = useSyncExternalStore(outlines.subscribe, outlines.current);
  // what the person collapsed, per view: everything else is open
  const [collapsed, setCollapsed] = useState<Record<string, readonly string[]>>({});
  const root = useRef<HTMLDivElement>(null);
  const entries = shown?.value.entries;
  const pages = shown?.value.pages?.sizes.length ? shown.value.pages : undefined;
  const { folded, toggle } = useFolded();
  const parents = useMemo(() => parentsOf(entries ?? []), [entries]);
  const closed = (shown && collapsed[shown.panelId]) || [];
  const active = shown?.value.active;
  // the entry the cursor is in, or the collapsed one that hides it
  const at = active && ((parents.get(active) ?? []).find((p) => closed.includes(p)) ?? active);
  const surfaceId = shown?.panelId;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolled as the entry or the view changes
  useEffect(() => {
    root.current?.querySelector("[aria-selected=true] > *")?.scrollIntoView?.({ block: "nearest" });
  }, [at, surfaceId]);

  if (!shown || !(entries?.length || pages))
    return (
      <p className="text-sm text-muted-foreground">
        {shown?.value.layers
          ? t("outline.noLayers", "Nothing is drawn yet. Every shape you draw is listed here.")
          : shown
            ? t("outline.empty", "This document has no headings or other parts to list yet.")
            : t(
                "outline.none",
                "No outline to show. Open a document with headings, code or other parts.",
              )}
      </p>
    );
  const list = entries?.length ? (
    <div ref={root} className={cn("flex flex-col gap-2", pages && "min-h-0 overflow-y-auto")}>
      <Tree
        key={shown.panelId}
        aria-label={
          shown.value.layers ? t("outline.layers", "Layers") : t("outline.label", "Outline")
        }
        onKeyDown={(e) => {
          // as a block of a text is moved
          const to = { ArrowUp: "up", ArrowDown: "down" }[e.key] as "up" | "down" | undefined;
          const { move } = shown.value;
          const id = (e.target as HTMLElement)
            .closest("[role=treeitem]")
            ?.getAttribute("data-value");
          if (!move || !to || !id || !e.altKey || !e.shiftKey) return;
          e.preventDefault();
          move(id, to);
        }}
        selected={at ? [at] : []}
        expanded={[...parents.keys()].filter((id) => !closed.includes(id))}
        onExpandedChange={(open) =>
          setCollapsed({
            ...collapsed,
            [shown.panelId]: [...parents.keys()].filter((id) => !open.includes(id)),
          })
        }
        onActivate={(id) => outlines.go(id)}
      >
        {entries.map((e) => (
          <Entry key={e.id} entry={e} of={shown.value} />
        ))}
      </Tree>
      {shown.value.more ? (
        <p className="text-xs text-muted-foreground">
          {t("outline.more", "Only the first {count} entries are listed.", { count: parents.size })}
        </p>
      ) : null}
    </div>
  ) : null;
  if (!pages) return list;
  const thumbnails = (
    <OutlinePages key={shown.panelId} pages={pages} onGo={(page) => outlines.goToPage(page)} />
  );
  return (
    <div className="sw-fill flex flex-col gap-2 overflow-hidden">
      {list ? (
        <>
          <Section
            title={t("outline.contents", "Contents")}
            open={!folded.includes("contents")}
            toggle={() => toggle("contents")}
            // half of the view at most, while the pages are there too
            className={folded.includes("pages") ? "flex-1" : "max-h-1/2 shrink-0"}
          >
            {list}
          </Section>
          <Section
            title={pages.title}
            count={pages.sizes.length}
            open={!folded.includes("pages")}
            toggle={() => toggle("pages")}
            className="flex-1"
          >
            {thumbnails}
          </Section>
        </>
      ) : (
        thumbnails
      )}
    </div>
  );
}
