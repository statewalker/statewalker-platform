# @statewalker/core.ui.view-shadcn

The buttons, menus, dialogs, tables and other components that the platform's page and every fragment draw with. They are the [shadcn/ui](https://ui.shadcn.com/) components for React, in one package, with a toolbar, a tree and icons added. Views from different fragments look and behave alike because they share them, and a fix here reaches all of them.

## Provides

| Group | Components |
| --- | --- |
| Actions | `Button`, `Toggle`, `ToggleGroup`, `Toolbar` |
| Input | `Input`, `Textarea`, `Select`, `NativeSelect`, `Checkbox`, `Switch`, `RadioGroup`, `Label` |
| Menus | `Menubar`, `DropdownMenu`, `ContextMenu`, `PointMenu`, `Popover`, `Command` |
| Windows | `Dialog`, `AlertDialog`, `Tooltip`, `Toaster` with `toast` |
| Content | `Section`, `Card`, `Table`, `Tabs`, `Tree`, `Alert`, `Badge`, `Avatar`, `Icon` |
| Layout | `ResizablePanelGroup`, `ScrollArea`, `Separator`, `Collapsible` |
| Helpers | `cn`, which joins class names; `DirectionProvider`, `useDirection`, `isRtl` and `inlineKey`, for right-to-left text |

`Toolbar`, `Tree`, `Icon` and `PointMenu` are this package's own. The others follow shadcn/ui, so its documentation applies.

`./styles` is the stylesheet that tells Tailwind which classes the package uses. `./theme.css` is the Tailwind theme over shadcn/ui's variables (`bg-primary` and the others, and the dark variant); the platform's page has it already.

[The UI components reference](../../docs/reference/ui-components.md) lists every export, the variants of a button, and the keys of the toolbar and the tree.

## Requires

- React and React DOM 18 or later, installed by the application.
- Tailwind 4, and a stylesheet that defines shadcn/ui's theme variables (`--primary`, `--border` and the others). [`core.shell.browser`](../core.shell.browser/README.md) has one: a fragment's components in a platform page need nothing more.
- `radix-ui`, `lucide-react`, `cmdk`, `sonner`, `react-resizable-panels`, `class-variance-authority`, `clsx` and `tailwind-merge`.

## Use

Outside a platform page, import the styles once, in the application's stylesheet:

```css
@import "tailwindcss";
@import "@statewalker/core.ui.view-shadcn/styles";
```

### A dialog

```tsx
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@statewalker/core.ui.view-shadcn";

export const Settings = () => (
  <Dialog>
    <DialogTrigger asChild>
      <Button variant="outline" size="sm">Settings</Button>
    </DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Settings</DialogTitle>
      </DialogHeader>
    </DialogContent>
  </Dialog>
);
```

### A toolbar

```tsx
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
  ToolbarToggle,
} from "@statewalker/core.ui.view-shadcn";

<Toolbar aria-label="Formatting">
  <ToolbarButton aria-label="Undo" onClick={undo}>U</ToolbarButton>
  <ToolbarSeparator />
  <ToolbarToggle aria-label="Bold" pressed={bold} onPressedChange={setBold}>B</ToolbarToggle>
</Toolbar>;
```

### A tree of files

A folder's children are built only when it is open:

```tsx
import { Tree, TreeGroup, TreeItem, TreeItemContent } from "@statewalker/core.ui.view-shadcn";

interface Entry {
  name: string;
  children?: Entry[];
}

function Item({ entry, path }: { entry: Entry; path: string }) {
  const value = `${path}${entry.name}`;
  return (
    <TreeItem value={value}>
      <TreeItemContent>{entry.name}</TreeItemContent>
      {entry.children ? (
        <TreeGroup>
          {() => entry.children?.map((c) => <Item key={c.name} entry={c} path={`${value}/`} />)}
        </TreeGroup>
      ) : null}
    </TreeItem>
  );
}

<Tree aria-label="Files" defaultExpanded={["src"]} onActivate={open}>
  {files.map((entry) => <Item key={entry.name} entry={entry} path="" />)}
</Tree>;
```

## Architecture

Two kinds of code draw with these components: the page's own menus, panels and dialogs, and fragments' own React components. The standard A2UI components that most views are made of, such as `Button`, come from `@statewalker/webrun-views-react`. It has its own copies of the shadcn/ui components and uses the same theme variables, so they look the same; a change to a component here does not change them.

![Where the UI components are used: under the page's shell and the fragments' components, beside the standard A2UI components; the page exchanges actions and changes with view objects in the app runtime over A2UI](../../docs/diagrams/core/views.svg)

Inside the package:

```
  platform page, fragments' components
              │
  Toolbar, Tree, Icon, PointMenu         this package's own
              │
  shadcn/ui components                   styled with Tailwind classes and theme variables
              │
  Radix primitives, cmdk, sonner         behaviour, keyboard and accessibility
```

- **Components only.** The package knows nothing of runtimes, commands or views, and builds on no other package of the platform.
- **Colours are variables.** No component names a colour, so an application's brand and the dark theme apply without a change here.
- **Dialogs and menus stay in their fragment.** What a fragment's view opens is drawn at the end of the page, marked with the fragment's id (`FragmentScope`), so the styles an installed fragment brings apply there too.
- **Direction is logical.** Classes say start and end, not left and right, so a component follows the direction of the text around it.
- **Accessible by pattern.** The toolbar and the tree follow the [WAI-ARIA patterns](https://www.w3.org/WAI/ARIA/apg/patterns/): one tab stop, arrow keys inside, and the right roles.
- **Large trees stay fast.** Closed folders are not drawn, and a change redraws only the items it touches.

## Test

`pnpm test`, in jsdom:

- **Every component** mounts, passes on its properties and carries its `data-slot`.
- **Toolbar and Tree**: roles, one tab stop, every key, selection, a tree of 5,000 items, and both text directions.
- **Icons, menus at a point, class names** and the direction helpers.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Page**, layer 4 of 7: the page's connection to its runtime and the React renderer that draws the view objects.

- Builds on: nothing.
- Used by: [`core.shell.browser`](../core.shell.browser), [`devkit.app.node`](../devkit.app.node), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-tests`](../../fragments/org.statewalker.build-tests), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.developer`](../../fragments/org.statewalker.developer), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.extractions`](../../fragments/org.statewalker.extractions), [`org.statewalker.floor-plan`](../../fragments/org.statewalker.floor-plan), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.map-archives`](../../fragments/org.statewalker.map-archives), [`org.statewalker.maps`](../../fragments/org.statewalker.maps), [`org.statewalker.matrix`](../../fragments/org.statewalker.matrix), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.reports`](../../fragments/org.statewalker.reports), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`org.statewalker.scripts`](../../fragments/org.statewalker.scripts), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.sites`](../../fragments/org.statewalker.sites), [`org.statewalker.sql-pages`](../../fragments/org.statewalker.sql-pages), [`org.statewalker.sql-tables`](../../fragments/org.statewalker.sql-tables), [`org.statewalker.transcripts`](../../fragments/org.statewalker.transcripts), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.explorer`](../../fragments/system.explorer), [`system.help`](../../fragments/system.help), [`system.jobs`](../../fragments/system.jobs), [`system.members`](../../fragments/system.members).
<!-- layer:end -->
