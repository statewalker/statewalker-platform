# @statewalker/ui.view.shadcn

Shadcn/ui primitives and the `cn()` class-merging helper, one package for the platform's page renderer and the fragments' React client halves: every view imports the same primitives, and a fix lands everywhere at once.

## Provides

- `@statewalker/ui.view.shadcn`: the [shadcn/ui](https://ui.shadcn.com/) components (Radix-based React primitives): Button, Badge, Checkbox, RadioGroup, Dialog, AlertDialog, Alert, Card, Table, Tabs, Select, NativeSelect, Input, Textarea, Label, Separator, ScrollArea, Collapsible, Tooltip, Avatar, the `Resizable*` panels, Menubar, DropdownMenu, ContextMenu, Command and Sonner's `Toaster` and `toast`; `cn()`; two of its own, `Icon` (Lucide icons by name, file-type icons, an asset mask) and `PointMenu` (a menu at a point, over DropdownMenu, sized for touch).
- `@statewalker/ui.view.shadcn/styles`: `src/styles.css`, Tailwind v4 `@source` globs for the classes this package uses.

It owns no slots and no commands.

## Requires

- Peer dependencies `react` and `react-dom` (`>=18`); `radix-ui` and the `@radix-ui/react-*` packages, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `cmdk`, `sonner`.
- A host stylesheet on Tailwind v4 that defines the theme variables (`--primary`, `--muted-foreground`, `--border`, …), as `packages-react/core.workbench.view-shadcn/src/styles.css` does.

## Use

```sh
pnpm add @statewalker/ui.view.shadcn
```

Import the stylesheet once at boot, then the components:

```ts
import "@statewalker/ui.view.shadcn/styles";
```

### Examples

#### Button and Dialog

```tsx
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@statewalker/ui.view.shadcn";

<Dialog>
  <DialogTrigger asChild>
    <Button variant="outline" size="sm">Open</Button>
  </DialogTrigger>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>Settings</DialogTitle>
    </DialogHeader>
  </DialogContent>
</Dialog>;
```

`buttonVariants` (`class-variance-authority`): `variant` is one of
`default | destructive | outline | secondary | ghost | link`; `size` is one of
`default | xs | sm | lg | icon | icon-xs | icon-sm | icon-lg`. `asChild`
renders through a Radix `Slot`.

#### Resizable panels

```tsx
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@statewalker/ui.view.shadcn";

<ResizablePanelGroup orientation="horizontal">
  <ResizablePanel defaultSize="20%" minSize="180px">{sidebar}</ResizablePanel>
  <ResizableHandle />
  <ResizablePanel>{main}</ResizablePanel>
</ResizablePanelGroup>;
```

`ResizablePanelGroup` wraps `react-resizable-panels`' `Group`,
`ResizablePanel` is its `Panel`, `ResizableHandle` wraps its `Separator`.
Props are the library's (v4).

#### `cn()`

```ts
import { cn } from "@statewalker/ui.view.shadcn";

cn("px-2 py-1", isActive && "bg-background", "px-3"); // "py-1 bg-background px-3"
```

`cn` is `twMerge(clsx(...))`: `clsx` resolves conditionals, `tailwind-merge`
drops conflicting utilities so the last one wins.

#### Full export list

`cn`; `AlertDialog`, `AlertDialogAction`, `AlertDialogCancel`,
`AlertDialogContent`, `AlertDialogDescription`, `AlertDialogFooter`,
`AlertDialogHeader`, `AlertDialogOverlay`, `AlertDialogPortal`,
`AlertDialogTitle`, `AlertDialogTrigger`; `Avatar`, `AvatarFallback`,
`AvatarImage`; `Badge`, `badgeVariants`; `Button`, `buttonVariants`; `Card`, `CardContent`,
`CardDescription`, `CardFooter`, `CardHeader`, `CardTitle`; `Collapsible`,
`CollapsibleContent`, `CollapsibleTrigger`; `Dialog`, `DialogClose`,
`DialogContent`, `DialogDescription`, `DialogFooter`, `DialogHeader`,
`DialogOverlay`, `DialogPortal`, `DialogTitle`, `DialogTrigger`; `Input`;
`Label`; `Command`, `CommandDialog`, `CommandEmpty`, `CommandGroup`,
`CommandInput`, `CommandItem`, `CommandList`, `CommandSeparator`,
`CommandShortcut`; `ContextMenu`, `DropdownMenu` and `Menubar` with their
`Content`, `Group`, `Item`, `Label`, `Portal`, `Separator`, `Shortcut`, `Sub`,
`SubContent`, `SubTrigger` parts (plus `ContextMenuTrigger`,
`DropdownMenuTrigger`, `MenubarMenu`, `MenubarTrigger`); `Toaster`,
`ToasterProps`, `toast`; `ResizableHandle`, `ResizablePanel`, `ResizablePanelGroup`;
`ScrollArea`, `ScrollBar`; `Select`, `SelectContent`, `SelectGroup`,
`SelectItem`, `SelectLabel`, `SelectScrollDownButton`, `SelectScrollUpButton`,
`SelectSeparator`, `SelectTrigger`, `SelectValue`; `Separator`; `Tabs`,
`TabsContent`, `TabsList`, `TabsTrigger`; `Textarea`; `Tooltip`,
`TooltipContent`, `TooltipProvider`, `TooltipTrigger`; `Icon`, `fileIconName`, `setAssetBase`
(icons by name, or a fragment's SVG asset drawn as a mask in the text's colour).

## Test

`tests/`: smoke tests of the wrappers (they mount and forward the props the platform relies on), `cn()`, the icon badge and `PointMenu`'s behaviour, in jsdom. `pnpm test`.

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
