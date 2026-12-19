# @statewalker/ui.view.shadcn

## 0.2.0

### Minor Changes

- 24191dc: `Checkbox`: shadcn/ui's checkbox, for the platform's settings dialog (statewalker/statewalker-root#836).
- 37c79b5: Add `Badge` (shadcn/ui's, with `variant`) and `Icon`, `fileIconName`, `setAssetBase`: icons by name (Lucide, coloured per file type) or a fragment's SVG asset drawn as a mask in the text's colour.
- 0ec70ff: Add `PointMenu` (and `PointMenuEntry`): a menu at a point, for context menus and a menu bar's drop-downs, over `DropdownMenu`: entries with an icon, a key hint, a separator above, or a destructive look; a choice closes it, then runs the entry.
- f7c3e4e: Right-to-left: the components use logical utilities (`ms-`, `ps-`, `inset-s-`, `text-start`, `border-s`, `rounded-s`) and follow the nearest `dir`; `Tree` swaps ArrowLeft and ArrowRight under `dir="rtl"`; `Icon` mirrors the directional icons; new `isRtl(el)`, `inlineKey(key, el)`, and Radix's `DirectionProvider` and `useDirection` for the primitives.
- 40181f0: Upstream shadcn/ui's `Table` (`TableHeader`, `TableBody`, `TableFooter`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`) and `Alert` (`AlertTitle`, `AlertDescription`, `alertVariants`); `Icon` draws `workflow`, `play`, `circle-x` and `octagon-x` (the FSM process explorer, statewalker-root#792).
- 8e4602b: Drop the `./fragment` entry (an `init` that did nothing; nothing imports it) and the unused `@statewalker/shared-registry` dependency. The README follows the platform's template (statewalker/statewalker-root#836).

### Patch Changes

- 3b95c06: `Icon` draws four more names: `messages-square`, `send`, `library` and `quote` (the chat and wiki fragments, statewalker-platform#313).

## 0.1.5

### Patch Changes

- 4b18761: Add the workbench chrome's primitives: Menubar, DropdownMenu, ContextMenu (Radix), Command and CommandDialog (cmdk), and Sonner's `Toaster` coloured by the shadcn tokens, with `toast`.

## 0.1.4

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: README.md

## 0.1.1

### Patch Changes

- Initial public release from the statewalker multi-repo ecosystem.
