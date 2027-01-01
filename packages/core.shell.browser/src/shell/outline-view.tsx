// The Outline view: the parts of the document worked in, as the kit's tree. It follows the editor
// in front and its cursor; choosing an entry goes there. The workbench's `outline` view has no
// data: what an editor shows, unsaved typing included, only its page knows (outlines.ts).

import type { DocumentOutline, OutlineEntry } from "@statewalker/core.sdk/client";
import {
  cn,
  Icon,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemContent,
} from "@statewalker/core.ui.view-shadcn";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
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

/** The registry's component: this page's outlines. */
export const Outline = () => <OutlineView />;

export function OutlineView({ outlines = pageOutlines }: { outlines?: Outlines }) {
  const t = useT();
  const shown = useSyncExternalStore(outlines.subscribe, outlines.current);
  // what the person collapsed, per view: everything else is open
  const [collapsed, setCollapsed] = useState<Record<string, readonly string[]>>({});
  const root = useRef<HTMLDivElement>(null);
  const entries = shown?.value.entries;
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

  if (!shown || !entries?.length)
    return (
      <p className="text-sm text-muted-foreground">
        {shown
          ? t("outline.empty", "This document has no headings or other parts to list yet.")
          : t(
              "outline.none",
              "No outline to show. Open a document with headings, code or other parts.",
            )}
      </p>
    );
  return (
    <div ref={root} className="flex flex-col gap-2">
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
  );
}
