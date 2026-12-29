---
description: "Every export of core.ui.view-shadcn, button variants, and how the toolbar, the tree, icons and text direction behave."
---

# UI components

The detail behind [`@statewalker/core.ui.view-shadcn`](../../packages/core.ui.view-shadcn/README.md). The components that come from shadcn/ui take the properties of its [documentation](https://ui.shadcn.com/docs/components).

## Common rules

- Every part has a `data-slot` attribute with its name, for styles and tests.
- `asChild` draws the component as its child: `<Button asChild><a href="…">Open</a></Button>`.
- `cn(…)` joins class names, leaves out what is false, and lets the last of two conflicting Tailwind classes win.
- `Button` and `buttonVariants` take a `variant` (`default`, `destructive`, `outline`, `secondary`, `ghost`, `link`) and a `size` (`default`, `xs`, `sm`, `lg`, `icon`, `icon-xs`, `icon-sm`, `icon-lg`).
- `ResizablePanelGroup`, `ResizablePanel` and `ResizableHandle` take the properties of `react-resizable-panels` 4.

## Toolbar

A toolbar is one stop for the Tab key. The arrow keys, Home and End move inside it.

| Part | Is |
| --- | --- |
| `Toolbar` | The row. `orientation` is `horizontal`, which wraps, or `vertical`. Give it an `aria-label` |
| `ToolbarButton` | A `Button`, `ghost` and `sm` by default |
| `ToolbarToggle` | A `Toggle`: pressed or not |
| `ToolbarToggleGroup`, `ToolbarToggleItem` | A choice. With `type="single"`, one at a time |
| `ToolbarGroup` | Items that belong together |
| `ToolbarSeparator` | A line between them. It is hidden where a wrapped row would start or end with it |

## Tree

| Part | Is |
| --- | --- |
| `Tree` | The tree. Give it an `aria-label` |
| `TreeItem` | An item, with its `value`. `disabled` items can be focused, not used |
| `TreeItemContent` | Its row |
| `TreeItemIndicator` | Its chevron |
| `TreeGroup` | Its children, drawn only while it is open. As a function, they are also built only then |

| Key or click | Does |
| --- | --- |
| Up, Down, Home, End | Moves |
| Right | Opens; when open, goes to the first child |
| Left | Closes; when closed, goes to the parent |
| Enter, or a click on the row | Selects and calls `onActivate` |
| Space | Selects |
| `*` | Opens all items beside this one |
| A letter | Goes to the next item that starts with it |
| A click on the chevron | Opens or closes |

Right and Left are swapped in right-to-left text.

| Property | Meaning |
| --- | --- |
| `selectionMode` | `single` (default), `multiple` (with Ctrl or Cmd and a click, or Space) or `none` |
| `expanded`, `defaultExpanded`, `onExpandedChange` | The open items, as a list of values: yours to control, or the tree's |
| `selected`, `defaultSelected`, `onSelectedChange` | The same for the selection |
| `focus="tree"` | The tree takes the focus itself and leaves the keys to you. You then pass each item's `level`, `expandable`, `expanded` and `selected`. For a tree that shows only a window of a long list |

`--tree-indent` sets the indent of a level, `1rem` by default.

## Icons and menus

- `Icon` draws a [Lucide](https://lucide.dev/icons/) icon by name. A name with a slash is a fragment's own SVG file, drawn in the text's colour. An unknown name is drawn as a file.
- `fileIconName(name)` gives the icon for a file name. `setAssetBase` says where the SVG files are.
- `PointMenu` opens a menu at a point, for a right click or a long touch.

## Text direction

Components follow the nearest `dir` attribute.

- `DirectionProvider` tells the menus, tabs and toolbars the direction, because they do not read `dir`. The platform's page provides it.
- `useDirection` reads it. `isRtl(element)` reads the nearest `dir`. `inlineKey(key, element)` swaps the left and right arrow keys in right-to-left text.
- `Icon` mirrors the icons that point along the text, such as `chevron-right`, `list` and `send`.

## All exports

- `cn`
- `DirectionProvider`, `inlineKey`, `isRtl`, `useDirection`
- `Alert`, `AlertDescription`, `AlertTitle`, `alertVariants`
- `AlertDialog`, `AlertDialogAction`, `AlertDialogCancel`, `AlertDialogContent`, `AlertDialogDescription`, `AlertDialogFooter`, `AlertDialogHeader`, `AlertDialogOverlay`, `AlertDialogPortal`, `AlertDialogTitle`, `AlertDialogTrigger`
- `Avatar`, `AvatarFallback`, `AvatarImage`
- `Badge`, `badgeVariants`
- `Button`, `buttonVariants`
- `Section`, `SectionContent`, `SectionDescription`, `SectionHeader`, `SectionTitle`: a part of a panel, without a frame
- `Card`, `CardContent`, `CardDescription`, `CardFooter`, `CardHeader`, `CardTitle`
- `Checkbox`
- `Collapsible`, `CollapsibleContent`, `CollapsibleTrigger`
- `Command`, `CommandDialog`, `CommandEmpty`, `CommandGroup`, `CommandInput`, `CommandItem`, `CommandList`, `CommandSeparator`, `CommandShortcut`
- `ContextMenu`, `DropdownMenu` and `Menubar` with their `Content`, `Group`, `Item`, `Label`, `Portal`, `Separator`, `Shortcut`, `Sub`, `SubContent`, `SubTrigger` parts (plus `ContextMenuTrigger`, `DropdownMenuTrigger`, `MenubarMenu`, `MenubarTrigger`)
- `Dialog`, `DialogClose`, `DialogContent`, `DialogDescription`, `DialogFooter`, `DialogHeader`, `DialogOverlay`, `DialogPortal`, `DialogTitle`, `DialogTrigger`
- `Icon`, `fileIconName`, `setAssetBase`
- `Input`
- `Label`
- `NativeSelect`, `NativeSelectOptGroup`, `NativeSelectOption`
- `PointMenu`, `PointMenuEntry`
- `Progress`
- `RadioGroup`, `RadioGroupItem`
- `ResizableHandle`, `ResizablePanel`, `ResizablePanelGroup`
- `ScrollArea`, `ScrollBar`
- `Select`, `SelectContent`, `SelectGroup`, `SelectItem`, `SelectLabel`, `SelectScrollDownButton`, `SelectScrollUpButton`, `SelectSeparator`, `SelectTrigger`, `SelectValue`
- `Separator`
- `Table`, `TableBody`, `TableCaption`, `TableCell`, `TableFooter`, `TableHead`, `TableHeader`, `TableRow`
- `Tabs`, `TabsContent`, `TabsList`, `TabsTrigger`
- `Textarea`
- `Toaster`, `ToasterProps`, `toast`
- `Toggle`, `toggleVariants`
- `ToggleGroup`, `ToggleGroupItem`
- `Toolbar`, `ToolbarButton`, `ToolbarGroup`, `ToolbarSeparator`, `ToolbarToggle`, `ToolbarToggleGroup`, `ToolbarToggleItem`
- `Tree`, `TreeGroup`, `TreeItem`, `TreeItemContent`, `TreeItemIndicator`, `TreeItemProps`, `TreeProps`
- `Tooltip`, `TooltipContent`, `TooltipProvider`, `TooltipTrigger`
