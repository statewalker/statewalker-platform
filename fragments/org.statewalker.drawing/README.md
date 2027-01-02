# @statewalker/fragment.drawing

Drawings of shapes, texts and arrows that people and agents change together. A drawing is a file, `<name>.drawing`, with one object a line, so two people's changes of two objects are changes of two lines. Everyone takes back their own changes, and what others did stays. What is drawn comes as vector tiles, cut on the server, so a page loads only what it shows. A Markdown note shows a drawing in its text, and a click changes it there. A GeoJSON file opens in the same editor, with a hundred thousand or a million shapes too, and so do files of other fragments, such as SVG pictures. Other fragments add kinds of objects with tools of their own.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.drawing/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `new` | New Drawing | write | agent, mcp | `no-place`, `exists`, `not-a-drawing`, `no-object`, `bad-step`, `too-many` |
| `read` | Read a Drawing | read | agent, mcp | `not-found`, `not-a-drawing`, `unreadable`, `too-large`, `reading`, `too-many` |
| `edit` | Change a Drawing | write | agent, mcp | `not-found`, `not-a-drawing`, `unreadable`, `too-large`, `reading`, `no-object`, `bad-step`, `too-many` |
| `undo` | Undo in a Drawing | write | agent, mcp | `not-found`, `not-a-drawing`, `unreadable`, `too-large`, `reading` |
| `save-svg` | Save a Drawing as SVG | write | agent, mcp | `not-found`, `not-a-drawing`, `unreadable`, `too-large`, `reading`, `too-many`, `exists`, `not-svg` |
| `redo` | Redo in a Drawing | write | agent, mcp | `not-found`, `not-a-drawing`, `unreadable`, `too-large`, `reading` |

**View types**

`org.statewalker.drawing/editor`, `org.statewalker.drawing/note`, `org.statewalker.drawing/editor-hand`

**Menu items and keys**

- File: New Drawing (`new`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.drawing/drawings` | workspace | any |  |
| `org.statewalker.drawing/hands` | workspace | any |  |
| `org.statewalker.drawing/editor` | resource | ..drawing, ..geojson | `editor` |
| `org.statewalker.drawing/note` | resource | ..drawing, ..geojson | `inline` |
| `org.statewalker.drawing/picture` | resource | ..drawing, ..geojson | `picture` |
| `system.files/moves` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `keyOf`, `moved`, `dropped`, `fileOf`, `forget`, `fetch`, `at`, `others`, `complete`, `take`, `bring`, `objects`, `known`, `patched`, `text`, `filed`, `list`, `begin`, `more`, `end`, `wrong`, `page`, `toWrite`, `alarm`, `edit`, `undo`, `press`, `lifted`, `reach`, `svg`, `make`, `drop`, `look`, `within`, `rubbed`, `enter`, `tile`.
- Client half (`../client/client.tsx`): the components `VectorMap`, `VectorNote`.

**Requires**

`system.l10n/api` (adapter)
<!-- provides:end -->

- **`new`** makes a drawing, empty or with what `steps` make. **`edit`** changes one in steps, all of them or none: `create`, `remove`, `transform` (move, turn, scale, skew), `fit`, `style`, `set`, `group`, `ungroup`, `duplicate`, `order`, `into`, `align` and `cut`, which takes one area out of others: of those it names, or of all that it touches. A point of a map goes when its middle is in the area. A step may name what one before it made. The change is in the file before it is answered.
- **`read`** lists the objects from the bottom to the top, with their boxes: all of them, those in a part of the drawing, or some by their ids.
- **`save-svg`** writes the drawing as an SVG picture, beside it or where `to` says, and over no file. Its texts are texts: a browser without the font shows them in another, each line as long as it was.
- **`undo`** and **`redo`** work on the caller's own changes, up to 200 of them. An object that somebody else changed since keeps what they changed. An agent's changes are kept apart from those of its person.
- **The editor** (`org.statewalker.drawing/editor`) is what opens a `.drawing` file. It has two surfaces:
  - one that all share: where the tiles are, how MapLibre draws them, which of them changed, and the drawing's box;
  - one for each connection (`…/editor-hand`): where it looks (`camera`, a `continuous` field that others may set too), what is selected, the layers, and what the hand moves. It opens for whoever may read; every change is the `edit` command, as its caller.
- **The hand.** When a pointer comes down, the server answers what it takes and where that can go: freely, along a line, onto the edges and centers of its neighbors. The page draws the motion by itself and asks nothing until the hand lets go; then the server makes one change. The tiles around it stay as they are, and take over once they have it.
- The client half defines `VectorMap`. It gives the page ([guide 6](../../docs/guide/06-client-components.md)):
  - tools **in the hand**: Select (`V`), Move the View (`H`, or the space bar), Rectangle (`R`), Ellipse (`E`), Arrow (`A`), Path (`P`), Text (`T`), Pen (`N`), Highlighter (`M`), Eraser (`X`). Each that draws works with the keys too: the arrow keys move a cross, Enter presses there and lets go;
  - tools **at the selection**: colors, Duplicate (`Ctrl+D`), Cut Out of the Others, Group (`Ctrl+G`), Ungroup (`Ctrl+Shift+G`), Bring Forward, Send Backward, Delete Shape;
  - in the menus: New Layer, and Save as SVG;
  - the **layers**, in the Outline panel, and the **properties**: colors, line width, opacity, place, size, turn, and aligning several shapes.
- **An arrow's end holds on to the shape it is put on**, unless Ctrl is held or the shape is around the other end too. It lets go where the end is pulled away.
- **A path and a text are made in the page** and told when they are done. While a text is written, the drawing draws it, so that its lines break where they will be broken; the field over it has the caret. Escape ends writing and keeps the words. A double click opens the words of a text and the points of a path; of one longer than 60,000 characters it doesn't.
- **Ink is drawn by the page as it is written**, and waits for no answer: several strokes may be on their way, each seen until the tiles have it. A stylus gives its pressure; without one the line is thinner where the hand is fast. Its other end erases, the hand that holds it does nothing, and a finger moves the view from then on. The eraser takes whole strokes, all that its way comes over in one change, and no other shape.
- **The kinds of objects**: `rectangle`, `ellipse`, `ink` (a stroke: its `points` packed in a short text, drawn as one area in the color of its line), `path` (lines and curves), `text` (its lines broken to its width, if it has one), `arrow` (its ends may follow objects), `group` and `layer`. Other fragments add kinds of their own (see below). An object of a kind that nobody knows stays in the file, and is drawn and moved as its `drawn` says.
- **Kinds of other fragments.** A fragment provides `ObjectKinds` on the workspace: for each kind a title, the schema of its `props` and a tool, and `complete(objects, changed)`, which is asked after each change of its objects. It answers where they are now and what they look like: `drawn`, a few rectangles, ellipses, paths and texts. The answer is a part of the same change, in the file and when it is taken back. So a door goes with its wall, and both are seen in an application without that fragment too. [floor-plan](../org.statewalker.floor-plan) is the example.
- **Files of other fragments.** A fragment provides `DrawingFormats`: what the names of its files end with, `read`, which makes objects of a text, and `write`, which puts what differs into the text. The commands, the editor and the undo work on such a file as on a drawing. [svg](../org.statewalker.svg) is the one for SVG pictures; `editorRef(EDITOR, uri)` opens the editor.
- **Tiles**: `GET <runtime>/fragments/org.statewalker.drawing/tiles/<key>/<z>/<x>/<y>` answers a vector tile (MVT) to whoever may read the file. `Drawings.open(file)` tells the key and how many slots there are.
  - The drawing lies in the middle of a flat square, 1,048,576 units wide. At zoom 11 a unit is a pixel, in tiles of 512 pixels; zoom 18 is the last with tiles of its own. What lies outside of the square is not drawn.
  - The layers of slot 0 are `f0` (areas), `l0` (lines), `g0` (areas over lines) and `t0` (words), then come those of slot 1. Drawn in this order, they keep the order of the objects.
  - A feature has `id` (its object), `c` (colour) and `o` (opacity). A line has `w`, its width. A word has `t`, `z` (size), `r` (turn in degrees), `b` (1 for bold) and `e` (what goes between two letters, in sizes).
- **In a note.** `![Plan](plan.drawing)` in a Markdown text shows the drawing there (the view type `…/note`), as a picture, so that a note with many of them stays light. A click puts the editor in its place, with the same two surfaces and all tools; Done, Escape or a click in the text brings the picture back. An ordinary link stays a link.
- **The picture**: `GET …/pictures/<key>` answers the drawing as an SVG picture to whoever may read the file, and the resource view `picture` (`resource+picture://…`) gives it to other fragments, on white. A site built by [build-notebooks](../org.statewalker.build-notebooks) has it beside the drawing. It loads nothing and runs nothing.
- **Very many shapes.** A `.geojson` file is read piece by piece into tables of its instance, which finds, moves and cuts shapes there and never holds them all: a file may have 500 MB.
  - One of more than 8 MB is read while nobody waits. Until then the commands answer `reading` with how much is done, and the editor shows it.
  - Its areas, lines and points are `path` and `ellipse` objects, in the order of the file, without groups, texts, arrows or ink. Colors, widths and names are those of [simplestyle](https://github.com/mapbox/simplestyle-spec) (`fill`, `stroke`, `stroke-width`, `fill-opacity`, `marker-color`, `name`). All else that a feature has stays as it is, and a feature that nobody changes keeps its text. What holds several points or geometries stays in the file and is not shown.
  - The first place of the file is the middle of the drawing, and a unit is a meter there, or ten, a hundred and so on where the file spans more than 500 km. A file whose numbers are no degrees is taken as flat.
  - A tile of up to 2,000 shapes is cut from them; one with more is made of the four below it, while nobody waits. Who asks sooner gets some of the shapes all over it, and is told when it is whole.
  - A change is made of 5,000 shapes at most. It is in the file before it is answered when the file has up to 2 MB, and else some seconds after the last change. What somebody else wrote into the file is taken over with what is not in it yet; the steps to take back are then gone.
- **`changed`** is told after each change, with the tiles that are not as they were, of those that anybody asked for.
- Limits: a drawing of 30 MB, 1,000 steps in a call, an object of 1,000,000 characters.

### The file

```json
{"drawing":1}
{"id":"sun","kind":"ellipse","parent":null,"order":"a0","m":[1,0,0,1,40,20],"style":{"fill":"#ff4f00"},"props":{"w":80,"h":80}}
```

`order` sorts the objects of one parent from the bottom to the top, as text. `m` is the object's place in its parent, as in SVG's `matrix(a b c d e f)`. Only `id` and `kind` have to be there. Lines that nobody changes stay as they were written, also those of a person or of a program.

Somebody else may write into the file, by hand or with git: the next call takes that over, object by object, beside what was changed here.

## Requires

- `FileContent` and `Access` (`system.files`), to read and write the files as their caller may, and `FileMoves`: a drawing keeps its undo when its file is renamed or moved.
- `L10n` for its texts, `HelpSource` (`system.workbench`) for its help page.
- `perfect-freehand` makes the outline of a stroke.
- MapLibre GL draws the tiles, in a browser with WebGL. It loads nothing but the tiles and the fonts beside the page.
- clipper2-ts cuts areas out of each other.
- pretext breaks the lines of texts. It measures letters with widths that `scripts/record-letters.ts` recorded in a browser, for Latin and Cyrillic letters of Geist in two weights. Other letters count as wide as an average one, and Chinese, Japanese and Korean ones as wide as they are high.

## Use

```ts
const file = "resource://notes/plan.drawing";
await app.run(NewDrawing, {
  file,
  steps: [
    { do: "create", id: "a", kind: "rectangle", style: { fill: "#ff4f00" }, props: { w: 120, h: 60, r: 8 } },
    { do: "create", id: "b", kind: "ellipse", x: 300, style: { fill: "#111214" }, props: { w: 80, h: 80 } },
    { do: "create", kind: "arrow", style: { stroke: "#111214", width: 2 }, props: { from: { node: "a" }, to: { node: "b" } } },
  ],
});
// the arrow follows
await app.run(EditDrawing, { file, steps: [{ do: "transform", ids: ["b"], move: [0, 100], turn: 30 }] });
await app.run(UndoDrawing, { file }); // { file, changed: 1, ids: ["b"] }
```

## Test

- `tests/app.test.ts` (Node and workerd): which lines of the file a change touches, files written by others, each step, arrows, undo beside others' changes and across a sleep, moved files, and who may do what.
- `tests/tiles.test.ts` (Node and workerd): what a tile holds and in which order, which tiles are cut again after a change, who gets them, and that 10,000 objects open in under a second.
- `tests/shapes.test.ts` (Node and workerd): a GeoJSON file as objects, which of its features a change touches, cutting and undo, what others wrote meanwhile, its tiles, a large file, and who gets what.
- `tests/model.test.ts`: lines of text, outlines that cross themselves, slots, and arrows that follow each other.
- `tests/gestures.test.ts`: where a hand can go, and the change it makes there.
- `tests/views.test.ts` (Node and workerd): the two surfaces, and each of their actions, by two people at once; the drawing in a note, and who gets its picture.
- `tests/others.test.ts`: kinds of another fragment: drawn, moved, saved and taken back with what follows them, without that fragment too, and when it fails.
- `tests/making.test.ts`: shapes drawn by hand, what arrows hold on to, the points of paths, and the SVG.
- `tests/ink.test.ts`: how strokes are packed, their areas where they cross themselves, far and near, and what the eraser takes.
- `tests/canvas.test.ts` (jsdom): each tool, the pointer, fingers, the wheel and the keys, and what is drawn while a shape moves.
- `tests/tools.test.ts`: the tools, layers and values given to the page, and the steps they make.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the contract, and the texts in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`geo.shape-tiles`](../../packages/geo.shape-tiles), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.floor-plan`](../org.statewalker.floor-plan), [`org.statewalker.svg`](../org.statewalker.svg), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
