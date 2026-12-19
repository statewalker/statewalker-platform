// Tree: the WAI-ARIA tree pattern (role="tree", "treeitem" and "group") on the kit's Collapsible
// (statewalker-platform#208). A parent's group renders its children only while it is expanded,
// and each item reads its own state from a small store, so a tree of thousands of items redraws
// only the items whose state changed. Expansion and selection are controlled or not.
//
//   <Tree aria-label="Files" defaultExpanded={["src"]} onActivate={open}>
//     <TreeItem value="src">
//       <TreeItemContent>src</TreeItemContent>
//       <TreeGroup>{() => <TreeItem value="src/a.ts"><TreeItemContent>a.ts</TreeItemContent></TreeItem>}</TreeGroup>
//     </TreeItem>
//   </Tree>
//
// Keys (focus="items", the default: roving tabindex over the visible items): Down and Up, Home
// and End; Right expands, then goes to the first child; Left collapses, then goes to the parent;
// Enter activates (and selects); Space selects (toggles in "multiple"); * expands the siblings; a
// letter goes to the next item starting with it. With focus="tree" the tree itself takes the
// focus and its owner handles the keys and states (a windowed tree its runtime holds).

import { ChevronRight } from "lucide-react";
import * as React from "react";

import { cn } from "../cn.js";
import { inlineKey } from "../direction.js";
import { Collapsible, CollapsibleContent } from "./collapsible.js";

type SelectionMode = "none" | "single" | "multiple";

class TreeStore {
  expanded: ReadonlySet<string>;
  selected: ReadonlySet<string>;
  focused: string | undefined;
  #listeners = new Set<() => void>();
  constructor(expanded: Iterable<string>, selected: Iterable<string>) {
    this.expanded = new Set(expanded);
    this.selected = new Set(selected);
  }
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  emit() {
    for (const listener of this.#listeners) listener();
  }
}

type TreeApi = {
  store: TreeStore;
  selectionMode: SelectionMode;
  focus: "items" | "tree";
  setExpanded(values: readonly string[], open: boolean): void;
  select(value: string, how: "replace" | "toggle"): void;
  activate(value: string): void;
};

const TreeContext = React.createContext<TreeApi | null>(null);
/** The level of the items drawn here: 1 at the top, a group's parent's level plus one inside. */
const LevelContext = React.createContext(1);

type ItemState = {
  value: string;
  level: number;
  expandable: boolean;
  expanded: boolean;
  disabled: boolean;
  toggle(open?: boolean): void;
};
const ItemContext = React.createContext<ItemState | null>(null);

const sameSet = (a: ReadonlySet<string>, b: readonly string[]) =>
  a.size === b.length && b.every((v) => a.has(v));

function useTree(part: string): TreeApi {
  const tree = React.useContext(TreeContext);
  if (!tree) throw new Error(`${part} must be inside a Tree`);
  return tree;
}

function useStore<T>(store: TreeStore, read: (store: TreeStore) => T): T {
  return React.useSyncExternalStore(
    store.subscribe,
    () => read(store),
    () => read(store),
  );
}

/** The tree's items in their visible order (a collapsed group's are not rendered). */
const itemsOf = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>("[role=treeitem]")].filter(
    (e) => e.closest("[role=tree]") === root,
  );

const parentOf = (item: HTMLElement, root: HTMLElement) => {
  const parent = item.parentElement?.closest<HTMLElement>("[role=treeitem]");
  return parent && root.contains(parent) ? parent : undefined;
};

const textOf = (item: HTMLElement) =>
  (item.querySelector("[data-slot=tree-item-content]")?.textContent ?? item.textContent ?? "")
    .trim()
    .toLowerCase();

const typing = (t: EventTarget) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

type TreeProps = Omit<React.ComponentProps<"div">, "onSelect"> & {
  /** "single" (default), "multiple" (aria-multiselectable) or "none" (no aria-selected). */
  selectionMode?: SelectionMode;
  selected?: readonly string[];
  defaultSelected?: readonly string[];
  onSelectedChange?: (selected: string[]) => void;
  expanded?: readonly string[];
  defaultExpanded?: readonly string[];
  onExpandedChange?: (expanded: string[]) => void;
  /** Enter, or a click on an item's content. */
  onActivate?: (value: string) => void;
  /** "items": roving tabindex and the pattern's keys; "tree": the tree takes the focus, its
   * owner handles the keys (and passes each item's state). */
  focus?: "items" | "tree";
};

function Tree({
  selectionMode = "single",
  selected,
  defaultSelected = [],
  onSelectedChange,
  expanded,
  defaultExpanded = [],
  onExpandedChange,
  onActivate,
  focus = "items",
  className,
  onKeyDown,
  onFocus,
  ref,
  children,
  ...props
}: TreeProps) {
  const root = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(ref, () => root.current as HTMLDivElement);
  const [store] = React.useState(
    () => new TreeStore(expanded ?? defaultExpanded, selected ?? defaultSelected),
  );
  // A controlled state is the store's before the items render; the items not redrawn with the
  // tree hear of it after.
  let changed = false;
  if (expanded && !sameSet(store.expanded, expanded)) {
    store.expanded = new Set(expanded);
    changed = true;
  }
  if (selected && !sameSet(store.selected, selected)) {
    store.selected = new Set(selected);
    changed = true;
  }
  React.useLayoutEffect(() => {
    if (changed) store.emit();
  });

  const latest = React.useRef({
    expanded,
    selected,
    onExpandedChange,
    onSelectedChange,
    onActivate,
  });
  latest.current = { expanded, selected, onExpandedChange, onSelectedChange, onActivate };

  const api = React.useMemo<TreeApi>(
    () => ({
      store,
      selectionMode,
      focus,
      setExpanded(values, open) {
        const next = new Set(store.expanded);
        for (const v of values) open ? next.add(v) : next.delete(v);
        if (sameSet(store.expanded, [...next])) return;
        if (!latest.current.expanded) {
          store.expanded = next;
          store.emit();
        }
        latest.current.onExpandedChange?.([...next]);
      },
      select(value, how) {
        if (selectionMode === "none") return;
        const next = new Set(
          how === "toggle" && selectionMode === "multiple" ? store.selected : [],
        );
        if (how === "toggle" && next.has(value)) next.delete(value);
        else next.add(value);
        if (sameSet(store.selected, [...next])) return;
        if (!latest.current.selected) {
          store.selected = next;
          store.emit();
        }
        latest.current.onSelectedChange?.([...next]);
      },
      activate(value) {
        latest.current.onActivate?.(value);
      },
    }),
    [store, selectionMode, focus],
  );

  // One tab stop: the focused item, else the first selected one shown, else the first.
  React.useLayoutEffect(() => {
    const el = root.current;
    if (!el || focus !== "items") return;
    const items = itemsOf(el);
    const values = items.map((e) => e.getAttribute("data-value"));
    if (store.focused !== undefined && values.includes(store.focused)) return;
    const next = values.find((v) => v !== null && store.selected.has(v)) ?? values[0] ?? undefined;
    if (next === null || next === store.focused) return;
    store.focused = next;
    store.emit();
  });

  const keys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    const el = root.current;
    if (e.defaultPrevented || focus !== "items" || !el || typing(e.target)) return;
    const item = (e.target as HTMLElement).closest<HTMLElement>("[role=treeitem]");
    if (!item || !el.contains(item)) return;
    const items = itemsOf(el);
    const at = items.indexOf(item);
    const value = item.getAttribute("data-value") ?? "";
    const state = item.getAttribute("aria-expanded");
    // a disabled item takes the focus, but is never selected, activated, expanded or collapsed
    const disabled = (i: HTMLElement) => i.getAttribute("aria-disabled") === "true";
    const off = disabled(item);
    const go = (to: HTMLElement | undefined) => to?.focus();
    // Right and Left swap under right-to-left: Right goes towards the text's end (statewalker-root#914)
    switch (inlineKey(e.key, el)) {
      case "ArrowDown":
        go(items[at + 1]);
        break;
      case "ArrowUp":
        go(items[at - 1]);
        break;
      case "Home":
        go(items[0]);
        break;
      case "End":
        go(items[items.length - 1]);
        break;
      case "ArrowRight":
        if (off) break;
        if (state === "false") api.setExpanded([value], true);
        else if (state === "true") {
          const child = items[at + 1];
          if (child && parentOf(child, el) === item) go(child);
        }
        break;
      case "ArrowLeft":
        if (state === "true" && !off) api.setExpanded([value], false);
        else go(parentOf(item, el));
        break;
      case "Enter":
        if (off) break;
        if (selectionMode === "single") api.select(value, "replace");
        api.activate(value);
        break;
      case " ":
        if (off) break;
        api.select(value, selectionMode === "multiple" ? "toggle" : "replace");
        break;
      case "*": {
        const parent = parentOf(item, el);
        const siblings = items.filter(
          (i) =>
            parentOf(i, el) === parent &&
            i.getAttribute("aria-expanded") === "false" &&
            !disabled(i),
        );
        api.setExpanded(
          siblings.map((i) => i.getAttribute("data-value") ?? ""),
          true,
        );
        break;
      }
      default: {
        if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
        const key = e.key.toLowerCase();
        const order = [...items.slice(at + 1), ...items.slice(0, at)];
        go(order.find((i) => textOf(i).startsWith(key)));
      }
    }
    e.preventDefault();
  };

  return (
    <TreeContext.Provider value={api}>
      <LevelContext.Provider value={1}>
        <div
          ref={root}
          role="tree"
          data-slot="tree"
          aria-multiselectable={selectionMode === "multiple" || undefined}
          tabIndex={focus === "tree" ? 0 : undefined}
          className={cn("flex flex-col outline-none", className)}
          onKeyDown={keys}
          onFocus={(e) => {
            onFocus?.(e);
            if (focus !== "items") return;
            const item = (e.target as HTMLElement).closest("[role=treeitem]");
            const value = item?.getAttribute("data-value");
            if (!item || e.target !== item || value == null || value === store.focused) return;
            store.focused = value;
            store.emit();
          }}
          {...props}
        >
          {children}
        </div>
      </LevelContext.Provider>
    </TreeContext.Provider>
  );
}

type TreeItemProps = React.ComponentProps<"div"> & {
  value: string;
  /** The item's level; by default its place in the nesting. */
  level?: number;
  /** A parent (aria-expanded); by default whether it has a TreeGroup. */
  expandable?: boolean;
  /** Its expansion and selection when its owner holds them (overrides the tree's). */
  expanded?: boolean;
  selected?: boolean;
  disabled?: boolean;
};

/** An item: its content (TreeItemContent) and, for a parent, its children (TreeGroup). */
function TreeItem({
  value,
  level,
  expandable,
  expanded,
  selected,
  disabled = false,
  className,
  style,
  children,
  ref,
  ...props
}: TreeItemProps) {
  const tree = useTree("TreeItem");
  const nested = React.useContext(LevelContext);
  const own = level ?? nested;
  const hasGroup = React.Children.toArray(children).some(
    (c) => React.isValidElement(c) && c.type === TreeGroup,
  );
  const canExpand = expandable ?? hasGroup;
  const isExpanded = useStore(tree.store, (s) => expanded ?? s.expanded.has(value));
  const isSelected = useStore(tree.store, (s) => selected ?? s.selected.has(value));
  const focused = useStore(tree.store, (s) => s.focused === value);
  const el = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(ref, () => el.current as HTMLDivElement);

  const toggle = (open = !isExpanded) => {
    const item = el.current;
    // the focus inside a collapsing parent stays in the tree, on the parent
    if (!open && item && item !== document.activeElement && item.contains(document.activeElement))
      item.focus();
    tree.setExpanded([value], open);
  };
  const state: ItemState = {
    value,
    level: own,
    expandable: canExpand,
    expanded: canExpand && isExpanded,
    disabled,
    toggle,
  };

  const item = (
    <div
      ref={el}
      role="treeitem"
      data-slot="tree-item"
      data-value={value}
      aria-level={own}
      aria-expanded={canExpand ? isExpanded : undefined}
      aria-selected={
        tree.selectionMode === "none" && selected === undefined ? undefined : isSelected
      }
      aria-disabled={disabled || undefined}
      tabIndex={tree.focus === "items" ? (focused ? 0 : -1) : undefined}
      className={cn("outline-none", className)}
      style={{ "--tree-level": own - 1, ...style } as React.CSSProperties}
      {...props}
    >
      <ItemContext.Provider value={state}>{children}</ItemContext.Provider>
    </div>
  );
  return hasGroup ? (
    <Collapsible asChild open={canExpand && isExpanded} onOpenChange={toggle}>
      {item}
    </Collapsible>
  ) : (
    item
  );
}

function useItem(part: string): ItemState {
  const item = React.useContext(ItemContext);
  if (!item) throw new Error(`${part} must be inside a TreeItem`);
  return item;
}

/** A parent's chevron, turned while it is expanded; a click toggles it. */
function TreeItemIndicator({ className, onClick, ...props }: React.ComponentProps<"span">) {
  const item = useItem("TreeItemIndicator");
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a pointer's shortcut; keys use Left and Right
    // biome-ignore lint/a11y/useKeyWithClickEvents: the tree's keys act on the focused item
    <span
      data-slot="tree-item-indicator"
      aria-hidden="true"
      className={cn("grid size-4 shrink-0 place-items-center text-muted-foreground", className)}
      onClick={(e) => {
        onClick?.(e);
        e.stopPropagation();
        if (e.defaultPrevented || item.disabled) return;
        e.currentTarget.closest<HTMLElement>("[role=treeitem]")?.focus();
        item.toggle();
      }}
      {...props}
    >
      <ChevronRight
        className={cn(
          "size-3.5 transition-transform rtl:-scale-x-100",
          item.expanded && "rotate-90 rtl:-rotate-90",
        )}
      />
    </span>
  );
}

/** An item's row: indented by its level, the chevron of a parent, then its children. A click
 * selects it (Ctrl or Cmd toggles in "multiple"), focuses it and activates it. */
function TreeItemContent({
  className,
  style,
  children,
  onClick,
  indicator = true,
  ...props
}: React.ComponentProps<"div"> & { indicator?: boolean }) {
  const tree = useTree("TreeItemContent");
  const item = useItem("TreeItemContent");
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the treeitem around it is the control
    // biome-ignore lint/a11y/useKeyWithClickEvents: the tree's keys act on the focused item
    <div
      data-slot="tree-item-content"
      className={cn(
        "flex min-h-7 cursor-default items-center gap-1 rounded-md py-0.5 pe-2 text-sm select-none",
        "hover:bg-accent hover:text-accent-foreground",
        "[[aria-selected=true]>&]:bg-accent [[aria-selected=true]>&]:font-medium [[aria-selected=true]>&]:text-accent-foreground",
        "[:focus-visible>&]:ring-2 [:focus-visible>&]:ring-ring/50 [:focus-visible>&]:ring-inset",
        "[[aria-disabled=true]>&]:pointer-events-none [[aria-disabled=true]>&]:opacity-50",
        className,
      )}
      style={{
        paddingInlineStart: `calc(${item.level - 1} * var(--tree-indent, 1rem) + 0.25rem)`,
        ...style,
      }}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || item.disabled) return;
        const toggle = tree.selectionMode === "multiple" && (e.ctrlKey || e.metaKey);
        tree.select(item.value, toggle ? "toggle" : "replace");
        e.currentTarget.closest<HTMLElement>("[role=treeitem]")?.focus();
        if (!toggle) tree.activate(item.value);
      }}
      {...props}
    >
      {indicator ? (
        item.expandable ? (
          <TreeItemIndicator />
        ) : (
          <span aria-hidden="true" className="size-4 shrink-0" />
        )
      ) : null}
      {children}
    </div>
  );
}

/** Renders a function's children when it mounts (a collapsed group's never are), and again only
 * when the function changes, not when its item's state does. */
const Lazy = React.memo(function Lazy({ render }: { render: () => React.ReactNode }) {
  return <>{render()}</>;
});

/** A parent's children (role="group"), rendered only while it is expanded; pass a function to
 * build them only then too. */
function TreeGroup({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof CollapsibleContent>, "children"> & {
  children?: React.ReactNode | (() => React.ReactNode);
}) {
  const item = useItem("TreeGroup");
  return (
    <CollapsibleContent
      role="group"
      data-slot="tree-group"
      className={cn("flex flex-col", className)}
      {...props}
    >
      <LevelContext.Provider value={item.level + 1}>
        {typeof children === "function" ? <Lazy render={children} /> : children}
      </LevelContext.Provider>
    </CollapsibleContent>
  );
}

export type { TreeItemProps, TreeProps };
export { Tree, TreeGroup, TreeItem, TreeItemContent, TreeItemIndicator };
