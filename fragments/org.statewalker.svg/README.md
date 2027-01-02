# @statewalker/fragment.svg

Opens SVG files as drawings: a person draws rectangles, ellipses, lines and texts, moves, sizes, colors and orders them, and hides or locks a layer. The file's own text is changed, one shape at a time: comments, layers and everything else another program wrote stay as they were. It is also the example of an editor that draws no toolbar or panel of its own: it gives the page its tools, and the page draws them.

## Provides

<!-- provides:begin (pnpm run docs) -->
**View types**

`org.statewalker.svg/editor`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.svg/editor` | resource | image/svg+xml, ..svg | `editor` |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Client half (`../client/client.ts`): the components `DrawingEditor`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- The editor (`org.statewalker.svg/editor`) is what opens an `.svg` file; the text editor stays under **Open With…**. An empty `.svg` file is an empty page.
- The file's text is a draft shared by everyone who has the file open, as a note's is. A pause in the changes saves it; a file changed elsewhere meanwhile asks whose version stays.
- The client half defines `DrawingEditor`. It gives the page ([guide 6](../../docs/guide/06-client-components.md)):
  - tools **in the hand**: Select (`V`), Rectangle (`R`), Ellipse (`E`), Line (`L`), Text (`T`), in a strip at the edge that can be dragged out as a floating palette;
  - tools **at the selection**: fill and line color, Duplicate (`Ctrl+D`), Bring Forward, Send Backward, Delete Shape (`Delete`), beside the shape and in the bar;
  - the **layers**, in the Outline panel: each shape with its name (Inkscape's label, its `<title>`, its `id`), to hide, lock and reorder;
  - the **properties** of the shape: colors, line width, opacity, place and size, a text's words and size.
- Changes of a shape go into its own attributes where it has them (`x`, `cx`, `width`), into a `transform` where it hasn't (a path, a group), and into `style` where the file keeps its colors there.
- **A file is not trusted.** It is drawn in a sandboxed frame without scripts, under a policy that loads nothing: no script or event handler runs, and no image, font or style is fetched from elsewhere. Pictures inside the file (`data:`) are shown; linked ones are not.

What it doesn't do: curves are moved and sized, not redrawn point by point; several shapes are not selected at once; gradients and filters are shown and kept, and not edited.

## Requires

- `@statewalker/system.files` (`FileContent`, and the draft that two writers share), `@statewalker/system.l10n` (`L10n`, the editor's texts) and `@statewalker/system.workbench` (`HelpSource`, its help page).
- `@statewalker/core.sdk` (with `./client`). The client half uses no React and no library.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import svg from "@statewalker/fragment.svg";
import files from "@statewalker/system.files";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, withServer(files, filesServer), svg], {
  owner: "alice",
});
const uri = "resource://notes/rooms.svg";
await app.run(WriteFile, {
  uri,
  text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30"><rect width="20" height="30"/></svg>',
});
await app.run(OpenResource, { uri }); // { surfaceId } of its editor
```

An application includes it by listing `org.statewalker.svg` in its `Application.fragments`, as the files and kitchen sink applications do.

## Test

- `tests/source.test.ts`: an SVG file read and changed as text: one attribute, one shape, the rest byte for byte.
- `tests/shapes.test.ts`: what is a layer, names, colors, and moves and sizes of every kind of shape.
- `tests/client.test.ts` (jsdom): the tools, layers and values given to the page, and what they write; undo; keys; a locked shape; a reader; the frame that runs and loads nothing.
- `tests/app.test.ts` (Node): an SVG file opens in the editor, and in the text editor when asked to; a write from elsewhere is shown.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the package's contract, and its texts in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
