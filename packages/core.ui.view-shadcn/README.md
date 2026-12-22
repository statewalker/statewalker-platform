# @statewalker/core.ui.view-shadcn

The [shadcn/ui](https://ui.shadcn.com/) components and the `cn()` class helper, in one package that the platform's page and every fragment's React client half import. Every view draws with the same primitives, so a fix lands everywhere at once.

## Provides

- `.`: the shadcn/ui components (Radix-based React primitives): Button, Badge, Checkbox, RadioGroup, Dialog, AlertDialog, Alert, Card, Table, Tabs, Select, NativeSelect, Input, Textarea, Label, Separator, ScrollArea, Collapsible, Toggle, ToggleGroup, Tooltip, Avatar, the `Resizable*` panels, Menubar, DropdownMenu, ContextMenu, Command, and Sonner's `Toaster` and `toast`; `cn()`; and its own, built from those: `Toolbar` (the WAI-ARIA toolbar pattern on Button, Toggle, ToggleGroup and Separator), `Tree` (the WAI-ARIA tree pattern on Collapsible), `Icon` (Lucide icons by name, file-type icons, a fragment's SVG asset drawn as a mask in the text's colour) and `PointMenu` (a menu at a point, over DropdownMenu, sized for touch).
- `./styles`: `src/styles.css`, Tailwind v4 `@source` globs for the classes this package uses.

`buttonVariants` (`class-variance-authority`): `variant` is one of `default | destructive | outline | secondary | ghost | link`; `size` is one of `default | xs | sm | lg | icon | icon-xs | icon-sm | icon-lg`. `asChild` renders through a Radix `Slot`. `ResizablePanelGroup` wraps `react-resizable-panels`' `Group`, `ResizablePanel` is its `Panel`, `ResizableHandle` wraps its `Separator`; their props are the library's (v4). `cn` is `twMerge(clsx(...))`: `clsx` resolves conditionals, `tailwind-merge` drops conflicting utilities so the last one wins. Every part sets `data-slot`, as shadcn's new-york v4 components do.

`Toolbar` is `role="toolbar"` with one tab stop: the arrow keys, Home and End move between its items (Radix's Toolbar primitive); `orientation` is `horizontal` (default, the row wraps) or `vertical`. `ToolbarButton` is a `Button` (`variant="ghost"`, `size="sm"` by default), `ToolbarToggle` a `Toggle` (`aria-pressed`), `ToolbarToggleGroup` a `ToggleGroup` whose items join the toolbar's roving focus (`type="single"`: radios with `aria-checked`), `ToolbarGroup` a `role="group"` of items, `ToolbarSeparator` the `Separator` across the toolbar, hidden (`data-wrapped`, kept in the layout) where it would start or end a line of a wrapped row. Slots: `toolbar`, `toolbar-group`, `toolbar-separator`, `toolbar-button`, `toolbar-toggle`, `toolbar-toggle-group`, `toolbar-toggle-item`.

`Tree` is `role="tree"`, each `TreeItem` a `treeitem` (`aria-level`, `aria-expanded` on a parent, `aria-selected`), a parent's `TreeGroup` a `group` on `CollapsibleContent`: its children render only while it is expanded (a function as its children builds them only then). Keys, with one tab stop (the focused item): Down and Up, Home and End; Right expands, then goes to the first child; Left collapses, then goes to the parent (the two swapped under right-to-left); Enter activates (`onActivate`, and selects); Space selects; `*` expands the siblings; a letter goes to the next item starting with it. A click on a `TreeItemContent` selects, focuses and activates; on its chevron (`TreeItemIndicator`) toggles. A `disabled` item (`aria-disabled`) takes the focus but is never selected, activated, expanded or collapsed, by a key or a click. `selectionMode` is `single` (default), `multiple` (Ctrl or Cmd-click and Space toggle; `aria-multiselectable`) or `none`. Expansion (`expanded`, `defaultExpanded`, `onExpandedChange`) and selection (`selected`, `defaultSelected`, `onSelectedChange`) are controlled or not, as lists of values. Each item reads its own state from the tree's store, so a change redraws only the items it changes. With `focus="tree"` the tree itself takes the focus and its owner handles the keys and passes each item's `level`, `expandable`, `expanded` and `selected` (the explorer's windowed tree, which its runtime holds). The indent is `--tree-indent` (1rem) per level. Slots: `tree`, `tree-item`, `tree-item-content`, `tree-item-indicator`, `tree-group`.

Right-to-left: every component uses logical utilities (`ms-`, `ps-`, `inset-s-`, `text-start`, `border-s`, `rounded-s`), so it follows the nearest `dir`. `DirectionProvider` (Radix's) gives the direction to Radix's primitives (menus and submenus, tabs, toolbars, toggle and radio groups), which do not read the document's `dir`, and `useDirection` reads it; `isRtl(el)` reads the nearest `dir`; `inlineKey(key, el)` swaps ArrowLeft and ArrowRight under right-to-left, as `Tree` does; `Icon` mirrors the icons that point along the text (`chevron-right`, `file-input`, `list`, `list-tree`, `quote`, `send`), and the menus' submenu chevrons mirror too.

The full export list: `cn`; `DirectionProvider`, `inlineKey`, `isRtl`, `useDirection`; `Alert`, `AlertDescription`, `AlertTitle`, `alertVariants`; `AlertDialog`, `AlertDialogAction`, `AlertDialogCancel`, `AlertDialogContent`, `AlertDialogDescription`, `AlertDialogFooter`, `AlertDialogHeader`, `AlertDialogOverlay`, `AlertDialogPortal`, `AlertDialogTitle`, `AlertDialogTrigger`; `Avatar`, `AvatarFallback`, `AvatarImage`; `Badge`, `badgeVariants`; `Button`, `buttonVariants`; `Card`, `CardContent`, `CardDescription`, `CardFooter`, `CardHeader`, `CardTitle`; `Checkbox`; `Collapsible`, `CollapsibleContent`, `CollapsibleTrigger`; `Command`, `CommandDialog`, `CommandEmpty`, `CommandGroup`, `CommandInput`, `CommandItem`, `CommandList`, `CommandSeparator`, `CommandShortcut`; `ContextMenu`, `DropdownMenu` and `Menubar` with their `Content`, `Group`, `Item`, `Label`, `Portal`, `Separator`, `Shortcut`, `Sub`, `SubContent`, `SubTrigger` parts (plus `ContextMenuTrigger`, `DropdownMenuTrigger`, `MenubarMenu`, `MenubarTrigger`); `Dialog`, `DialogClose`, `DialogContent`, `DialogDescription`, `DialogFooter`, `DialogHeader`, `DialogOverlay`, `DialogPortal`, `DialogTitle`, `DialogTrigger`; `Icon`, `fileIconName`, `setAssetBase`; `Input`; `Label`; `NativeSelect`, `NativeSelectOptGroup`, `NativeSelectOption`; `PointMenu`, `PointMenuEntry`; `RadioGroup`, `RadioGroupItem`; `ResizableHandle`, `ResizablePanel`, `ResizablePanelGroup`; `ScrollArea`, `ScrollBar`; `Select`, `SelectContent`, `SelectGroup`, `SelectItem`, `SelectLabel`, `SelectScrollDownButton`, `SelectScrollUpButton`, `SelectSeparator`, `SelectTrigger`, `SelectValue`; `Separator`; `Table`, `TableBody`, `TableCaption`, `TableCell`, `TableFooter`, `TableHead`, `TableHeader`, `TableRow`; `Tabs`, `TabsContent`, `TabsList`, `TabsTrigger`; `Textarea`; `Toaster`, `ToasterProps`, `toast`; `Toggle`, `toggleVariants`; `ToggleGroup`, `ToggleGroupItem`; `Toolbar`, `ToolbarButton`, `ToolbarGroup`, `ToolbarSeparator`, `ToolbarToggle`, `ToolbarToggleGroup`, `ToolbarToggleItem`; `Tree`, `TreeGroup`, `TreeItem`, `TreeItemContent`, `TreeItemIndicator`, `TreeItemProps`, `TreeProps`; `Tooltip`, `TooltipContent`, `TooltipProvider`, `TooltipTrigger`.

It owns no slots and no commands.

## Requires

- Peer dependencies `react` and `react-dom` (`>=18`); `radix-ui` and the `@radix-ui/react-*` packages, `react-resizable-panels`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `cmdk`, `sonner`.
- A host stylesheet on Tailwind v4 that defines the theme variables (`--primary`, `--muted-foreground`, `--border`, …), as `@statewalker/core.workbench.view-shadcn/styles.css` does, and imports `@statewalker/core.ui.view-shadcn/styles`.

## Use

```tsx
import { Button, cn, Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@statewalker/core.ui.view-shadcn";

<Dialog>
  <DialogTrigger asChild>
    <Button variant="outline" size="sm">Open</Button>
  </DialogTrigger>
  <DialogContent>
    <DialogHeader>
      <DialogTitle className={cn("px-2", isActive && "px-3")}>Settings</DialogTitle>
    </DialogHeader>
  </DialogContent>
</Dialog>;
```

The host's stylesheet imports `@statewalker/core.ui.view-shadcn/styles` once, so Tailwind emits the classes these components use.

A toolbar of buttons, toggles and a toggle group:

```tsx
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSeparator,
  ToolbarToggle,
  ToolbarToggleGroup,
  ToolbarToggleItem,
} from "@statewalker/core.ui.view-shadcn";

<Toolbar aria-label="Formatting">
  <ToolbarGroup>
    <ToolbarButton aria-label="Undo" onClick={undo}>U</ToolbarButton>
    <ToolbarToggle aria-label="Bold" pressed={bold} onPressedChange={setBold}>B</ToolbarToggle>
  </ToolbarGroup>
  <ToolbarSeparator />
  <ToolbarToggleGroup type="single" value={align} onValueChange={setAlign} aria-label="Align">
    <ToolbarToggleItem value="left" aria-label="Left">L</ToolbarToggleItem>
    <ToolbarToggleItem value="right" aria-label="Right">R</ToolbarToggleItem>
  </ToolbarToggleGroup>
</Toolbar>;
```

A file tree whose folders build their children only when expanded:

```tsx
import { Tree, TreeGroup, TreeItem, TreeItemContent } from "@statewalker/core.ui.view-shadcn";

function File({ node, path }: { node: Node; path: string }) {
  const value = `${path}${node.name}`;
  return (
    <TreeItem value={value}>
      <TreeItemContent>{node.name}</TreeItemContent>
      {node.children ? (
        <TreeGroup>
          {() => node.children?.map((c) => <File key={c.name} node={c} path={`${value}/`} />)}
        </TreeGroup>
      ) : null}
    </TreeItem>
  );
}

<Tree aria-label="Files" defaultExpanded={["src"]} onActivate={open}>
  {files.map((n) => <File key={n.name} node={n} path="" />)}
</Tree>;
```

## Test

jsdom with React Testing Library, `pnpm test`:

- `tests/components-smoke.test.tsx`, `tests/data-slot.test.tsx`: the wrappers mount, forward the props the platform relies on (`asChild` too), and carry their `data-slot`.
- `tests/cn.test.ts`: `cn()` joins classes, drops falsy ones, and keeps the last of conflicting Tailwind utilities.
- `tests/icon-badge.test.tsx`: `Icon` draws a Lucide icon by name, an unknown name as a plain file, a name with a slash as an asset mask, a file's icon by its extension; `Badge` with a variant.
- `tests/point-menu.test.tsx`: `PointMenu` lists its entries at a point, a choice closes it then runs the entry, and it keeps a column for icons.
- `tests/toolbar.test.tsx`: `Toolbar` is a labelled `toolbar` with one tab stop and the arrow keys, Home and End between its buttons, toggles (`aria-pressed`) and toggle group (`aria-checked`); a separator that starts or ends a wrapped line is marked `data-wrapped`; every part has its `data-slot`; `Toggle` and `ToggleGroup` too.
- `tests/tree.test.tsx`: `Tree` is a `tree` of `treeitem`s with their level, expansion and selection, a parent's children in a `group` rendered only while expanded (5,000 items: only the expanded drawn); one tab stop; Up, Down, Home, End, Right, Left (swapped under `dir="rtl"`), Enter, Space, `*` and type-ahead as the pattern says; single, multiple or no selection; controlled expansion asked and refused; the focus kept when a parent collapses; a disabled item passed over by the keys that act; `focus="tree"` leaving the keys to its owner.
- `tests/direction.test.tsx`: `isRtl` and `inlineKey` read the nearest `dir`, swapping ArrowLeft and ArrowRight only under right-to-left; `DirectionProvider` turns Radix's arrow keys (Tabs); `Icon` mirrors the directional icons (`rtl:-scale-x-100`) and no others.
- `tests/native-select.test.tsx`, `tests/radio-group.test.tsx`, `tests/table-alert.test.tsx`: NativeSelect, RadioGroup, Table and Alert behave as their native or ARIA roles.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Page**, layer 5 of 8: the page's runtime and the React renderer that draws the view objects.

- Builds on: nothing.
- Used by: [`core.workbench.view-shadcn`](../core.workbench.view-shadcn), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.matrix`](../../fragments/org.statewalker.matrix), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.explorer`](../../fragments/system.explorer), [`system.jobs`](../../fragments/system.jobs).
<!-- layer:end -->

## Internals

### Components are colorless without the host's theme

Components use semantic tokens (`bg-primary`, `text-muted-foreground`,
`border`, `ring`). Their values are CSS variables the host defines (as
`packages/core.workbench.view-shadcn/src/styles.css` does), not here. Without them the
components render, but with no colors, borders or focus rings.

### Classes missing from the host CSS

Tailwind v4 only emits classes it finds in scanned sources. If the host does
not import `@statewalker/core.ui.view-shadcn/styles` (or otherwise add an `@source`
for this package), components appear unstyled even though the theme is loaded.

### Local extensions

The components follow upstream shadcn/ui. The extra `Button` sizes `xs`,
`icon-xs`, `icon-sm`, `icon-lg` are added for dense UI such as dock tabs.

### Dependencies

- `@radix-ui/*`, `radix-ui` — accessible behavior behind each primitive (the Toolbar's roving
  focus is Radix's Toolbar primitive).
- `react-resizable-panels` — the `Resizable*` wrappers.
- `cmdk` — `Command*`; `sonner` — `Toaster` and `toast` (Sonner injects its
  own stylesheet; `Toaster` colours it from the tokens).
- `class-variance-authority` — `buttonVariants` and other variants.
- `clsx`, `tailwind-merge` — `cn()`.
- `lucide-react` — icons inside some primitives.

## License

MIT
