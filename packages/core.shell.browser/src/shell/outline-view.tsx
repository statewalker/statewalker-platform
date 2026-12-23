// The Outline view: the parts of the document worked in, as the kit's tree. It follows the editor
// in front and its cursor; choosing an entry goes there. The workbench's `outline` view has no
// data: what an editor shows, unsaved typing included, only its page knows (outlines.ts).

import type { OutlineEntry } from "@statewalker/core.sdk/client";
import { Tree, TreeGroup, TreeItem, TreeItemContent } from "@statewalker/core.ui.view-shadcn";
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

function Entry({ entry }: { entry: OutlineEntry }) {
  return (
    <TreeItem value={entry.id}>
      <TreeItemContent>
        <span className="min-w-0 truncate" dir="auto" title={entry.label}>
          {entry.label}
        </span>
        {entry.kind ? (
          <span className="ms-auto shrink-0 ps-2 text-xs font-normal text-muted-foreground">
            {entry.kind}
          </span>
        ) : null}
      </TreeItemContent>
      {entry.children?.length ? (
        <TreeGroup>
          {entry.children.map((c) => (
            <Entry key={c.id} entry={c} />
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
  const entries = shown?.outline.entries;
  const parents = useMemo(() => parentsOf(entries ?? []), [entries]);
  const closed = (shown && collapsed[shown.surfaceId]) || [];
  const active = shown?.outline.active;
  // the entry the cursor is in, or the collapsed one that hides it
  const at = active && ((parents.get(active) ?? []).find((p) => closed.includes(p)) ?? active);
  const surfaceId = shown?.surfaceId;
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
        key={shown.surfaceId}
        aria-label={t("outline.label", "Outline")}
        selected={at ? [at] : []}
        expanded={[...parents.keys()].filter((id) => !closed.includes(id))}
        onExpandedChange={(open) =>
          setCollapsed({
            ...collapsed,
            [shown.surfaceId]: [...parents.keys()].filter((id) => !open.includes(id)),
          })
        }
        onActivate={(id) => outlines.go(id)}
      >
        {entries.map((e) => (
          <Entry key={e.id} entry={e} />
        ))}
      </Tree>
      {shown.outline.more ? (
        <p className="text-xs text-muted-foreground">
          {t("outline.more", "Only the first {count} entries are listed.", { count: parents.size })}
        </p>
      ) : null}
    </div>
  );
}
