# @statewalker/ui.view.shadcn

The [shadcn/ui](https://ui.shadcn.com/) components and the `cn()` class helper, in one package that the platform's page and every fragment's React client half import. Every view draws with the same primitives, so a fix lands everywhere at once.

## Provides

- `.`: the shadcn/ui components (Radix-based React primitives): Button, Badge, Checkbox, RadioGroup, Dialog, AlertDialog, Alert, Card, Table, Tabs, Select, NativeSelect, Input, Textarea, Label, Separator, ScrollArea, Collapsible, Tooltip, Avatar, the `Resizable*` panels, Menubar, DropdownMenu, ContextMenu, Command, and Sonner's `Toaster` and `toast`; `cn()`; and two of its own: `Icon` (Lucide icons by name, file-type icons, a fragment's SVG asset drawn as a mask in the text's colour) and `PointMenu` (a menu at a point, over DropdownMenu, sized for touch).
- `./styles`: `src/styles.css`, Tailwind v4 `@source` globs for the classes this package uses.

`buttonVariants` (`class-variance-authority`): `variant` is one of `default | destructive | outline | secondary | ghost | link`; `size` is one of `default | xs | sm | lg | icon | icon-xs | icon-sm | icon-lg`. `asChild` renders through a Radix `Slot`. `ResizablePanelGroup` wraps `react-resizable-panels`' `Group`, `ResizablePanel` is its `Panel`, `ResizableHandle` wraps its `Separator`; their props are the library's (v4). `cn` is `twMerge(clsx(...))`: `clsx` resolves conditionals, `tailwind-merge` drops conflicting utilities so the last one wins.

The full export list: `cn`; `Alert`, `AlertDescription`, `AlertTitle`, `alertVariants`; `AlertDialog`, `AlertDialogAction`, `AlertDialogCancel`, `AlertDialogContent`, `AlertDialogDescription`, `AlertDialogFooter`, `AlertDialogHeader`, `AlertDialogOverlay`, `AlertDialogPortal`, `AlertDialogTitle`, `AlertDialogTrigger`; `Avatar`, `AvatarFallback`, `AvatarImage`; `Badge`, `badgeVariants`; `Button`, `buttonVariants`; `Card`, `CardContent`, `CardDescription`, `CardFooter`, `CardHeader`, `CardTitle`; `Checkbox`; `Collapsible`, `CollapsibleContent`, `CollapsibleTrigger`; `Command`, `CommandDialog`, `CommandEmpty`, `CommandGroup`, `CommandInput`, `CommandItem`, `CommandList`, `CommandSeparator`, `CommandShortcut`; `ContextMenu`, `DropdownMenu` and `Menubar` with their `Content`, `Group`, `Item`, `Label`, `Portal`, `Separator`, `Shortcut`, `Sub`, `SubContent`, `SubTrigger` parts (plus `ContextMenuTrigger`, `DropdownMenuTrigger`, `MenubarMenu`, `MenubarTrigger`); `Dialog`, `DialogClose`, `DialogContent`, `DialogDescription`, `DialogFooter`, `DialogHeader`, `DialogOverlay`, `DialogPortal`, `DialogTitle`, `DialogTrigger`; `Icon`, `fileIconName`, `setAssetBase`; `Input`; `Label`; `NativeSelect`, `NativeSelectOptGroup`, `NativeSelectOption`; `PointMenu`, `PointMenuEntry`; `RadioGroup`, `RadioGroupItem`; `ResizableHandle`, `ResizablePanel`, `ResizablePanelGroup`; `ScrollArea`, `ScrollBar`; `Select`, `SelectContent`, `SelectGroup`, `SelectItem`, `SelectLabel`, `SelectScrollDownButton`, `SelectScrollUpButton`, `SelectSeparator`, `SelectTrigger`, `SelectValue`; `Separator`; `Table`, `TableBody`, `TableCaption`, `TableCell`, `TableFooter`, `TableHead`, `TableHeader`, `TableRow`; `Tabs`, `TabsContent`, `TabsList`, `TabsTrigger`; `Textarea`; `Toaster`, `ToasterProps`, `toast`; `Tooltip`, `TooltipContent`, `TooltipProvider`, `TooltipTrigger`.

It owns no slots and no commands.

## Requires

- Peer dependencies `react` and `react-dom` (`>=18`); `radix-ui` and the `@radix-ui/react-*` packages, `react-resizable-panels`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `cmdk`, `sonner`.
- A host stylesheet on Tailwind v4 that defines the theme variables (`--primary`, `--muted-foreground`, `--border`, …), as `@statewalker/core.workbench.view-shadcn/styles.css` does, and imports `@statewalker/ui.view.shadcn/styles`.

## Use

```tsx
import { Button, cn, Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@statewalker/ui.view.shadcn";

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

The host's stylesheet imports `@statewalker/ui.view.shadcn/styles` once, so Tailwind emits the classes these components use.

## Test

jsdom with React Testing Library, `pnpm test`:

- `tests/components-smoke.test.tsx`, `tests/data-slot.test.tsx`: the wrappers mount, forward the props the platform relies on (`asChild` too), and carry their `data-slot`.
- `tests/cn.test.ts`: `cn()` joins classes, drops falsy ones, and keeps the last of conflicting Tailwind utilities.
- `tests/icon-badge.test.tsx`: `Icon` draws a Lucide icon by name, an unknown name as a plain file, a name with a slash as an asset mask, a file's icon by its extension; `Badge` with a variant.
- `tests/point-menu.test.tsx`: `PointMenu` lists its entries at a point, a choice closes it then runs the entry, and it keeps a column for icons.
- `tests/native-select.test.tsx`, `tests/radio-group.test.tsx`, `tests/table-alert.test.tsx`: NativeSelect, RadioGroup, Table and Alert behave as their native or ARIA roles.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Page**, layer 5 of 8: the page's runtime and the React renderer that draws the view objects.

- Builds on: nothing.
- Used by: [`core.workbench.view-shadcn`](../core.workbench.view-shadcn), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.explorer`](../../fragments/system.explorer).
<!-- layer:end -->

## Internals

### Components are colorless without the host's theme

Components use semantic tokens (`bg-primary`, `text-muted-foreground`,
`border`, `ring`). Their values are CSS variables the host defines (as
`packages-react/core.workbench.view-shadcn/src/styles.css` does), not here. Without them the
components render, but with no colors, borders or focus rings.

### Classes missing from the host CSS

Tailwind v4 only emits classes it finds in scanned sources. If the host does
not import `@statewalker/ui.view.shadcn/styles` (or otherwise add an `@source`
for this package), components appear unstyled even though the theme is loaded.

### Local extensions

The components follow upstream shadcn/ui. The extra `Button` sizes `xs`,
`icon-xs`, `icon-sm`, `icon-lg` are added for dense UI such as dock tabs.

### Dependencies

- `@radix-ui/*`, `radix-ui` — accessible behavior behind each primitive.
- `react-resizable-panels` — the `Resizable*` wrappers.
- `cmdk` — `Command*`; `sonner` — `Toaster` and `toast` (Sonner injects its
  own stylesheet; `Toaster` colours it from the tokens).
- `class-variance-authority` — `buttonVariants` and other variants.
- `clsx`, `tailwind-merge` — `cn()`.
- `lucide-react` — icons inside some primitives.

## License

MIT
