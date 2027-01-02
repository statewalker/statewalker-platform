# @statewalker/fragment.svg

Opens SVG files as drawings, in the editor of [drawing](../org.statewalker.drawing) or in its own: a person draws rectangles, ellipses, lines and texts, moves, sizes, colors and orders them, and hides or locks a layer. The file's own text is changed, one shape at a time: comments, layers and everything else another program wrote stay as they were. It is also the example of an editor that draws no toolbar or panel of its own: it gives the page its tools, and the page draws them.

## Provides

<!-- provides:begin (pnpm run docs) -->
**View types**

`org.statewalker.svg/editor`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.svg/editor` | resource | image/svg+xml, ..svg | `editor` |
| `org.statewalker.drawing/formats` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Client half (`../client/client.ts`): the components `DrawingEditor`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- **Which editor.** An `.svg` file opens in the editor of [drawing](../org.statewalker.drawing), with its tools, several people at once and an undo for each, when the application has that fragment and its canvas shows the file as a browser does. A file with gradients, filters, style sheets, pictures or texts of several styles opens in this fragment's own editor, so nothing is shown otherwise than it is.
- **SVG files as objects** (`DrawingFormats`): agents and people read and change an `.svg` file with the commands of the drawing fragment, whichever editor it opens in.
  - `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `path`, `text` and `g` are the drawing's rectangles, ellipses, paths, texts, groups and layers. Any other element is a frame that can be moved, and stays what it is.
  - A change is written into the attributes it is about. A `polygon` stays one until it gets a curve, a gradient stays until its shape gets another color, and what was taken out comes back letter by letter with Undo.
  - What SVG has no words for (an arrow that follows shapes, ink, a wall) is a group of paths that any program shows, with what it is in `data-drawing`.
- Its own editor (`org.statewalker.svg/editor`) is described below; the text editor stays under **Open With…**. An empty `.svg` file is an empty page.
- The file's text is a draft shared by everyone who has the file open, as a note's is. A pause in the changes saves it; a file changed elsewhere meanwhile asks whose version stays.
- The client half defines `DrawingEditor`. It gives the page ([guide 6](../../docs/guide/06-client-components.md)):
  - tools **in the hand**: Select (`V`), Rectangle (`R`), Ellipse (`E`), Line (`L`), Text (`T`), in a strip at the edge that can be dragged out as a floating palette;
  - tools **at the selection**: fill and line color, Duplicate (`Ctrl+D`), Bring Forward, Send Backward, Delete Shape (`Delete`), beside the shape and in the bar;
  - the **layers**, in the Outline panel: each shape with its name (Inkscape's label, its `<title>`, its `id`), to hide, lock and reorder;
  - the **properties** of the shape: colors, line width, opacity, place and size, a text's words and size.
- Changes of a shape go into its own attributes where it has them (`x`, `cx`, `width`), into a `transform` where it hasn't (a path, a group), and into `style` where the file keeps its colors there.
- **A file is not trusted.** It is drawn in a sandboxed frame without scripts, under a policy that loads nothing: no script or event handler runs, and no image, font or style is fetched from elsewhere. Pictures inside the file (`data:`) are shown; linked ones are not.

What its own editor doesn't do: curves are moved and sized, not redrawn point by point; several shapes are not selected at once; gradients and filters are shown and kept, and not edited.

## Requires

- `@statewalker/system.files` (`FileContent`, and the draft that two writers share), `@statewalker/system.l10n` (`L10n`, the editor's texts) and `@statewalker/system.workbench` (`HelpSource`, its help page).
- `@statewalker/fragment.drawing` (`DrawingFormats`, `EDITOR`), when the application has it.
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
- `tests/outline.test.ts`: the `d` of paths as points with handles: curves, smooth ones, arcs.
- `tests/format.test.ts`: a file as objects, each change in its place only, what comes back after it was taken out, groups made and taken apart, and every kind of object written and read again.
- `tests/canvas.test.ts` (Node and workerd): the same through the drawing fragment's commands: undo to the letter, somebody else's changes, renamed files, who may do what, and which editor a file opens in.
- `tests/client.test.ts` (jsdom): the tools, layers and values given to the page, and what they write; undo; keys; a locked shape; a reader; the frame that runs and loads nothing.
- `tests/app.test.ts` (Node): an SVG file opens in the editor, and in the text editor when asked to; a write from elsewhere is shown.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the package's contract, and its texts in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.drawing`](../org.statewalker.drawing), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
