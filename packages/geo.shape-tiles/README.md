# @statewalker/geo.shape-tiles

GeoJSON files of very many shapes, kept and drawn by a fragment's server part. It reads a file piece by piece into tables of its Durable Object, finds what lies in an area, changes shapes with an undo, and gives a page vector tiles, each of them kept until something in it changes. A file of 100,000 houses opens in seconds, and an edit of one house cuts only the tiles that show it again. Everything is plain TypeScript that runs in a Durable Object on every host.

## Provides

- **`ShapeTables`**: the tables of one file in an instance's SQLite. A fragment extends it. `begin`, `more` and `end` take the file, `tile` cuts a tile, `in` and `inside` find shapes, `change`, `whole` and `undo` edit them, and `page` gives the file's text back for writing.
- **`Readings`, `turnsOf`, `writeFrom`, `writeLast`, `stampOf`, `isStill`**: the runtime half's side. They give a file to its instance, while nobody waits if it is large, and write it back. A file that somebody else wrote meanwhile is never overwritten, and fragments that write the same file take turns.
- **`WORLD`, `there`, `back`**: longitudes and latitudes laid as the maps of the web lay them, so that a tile is the one they have at that address. Without `WORLD`, shapes lie on a flat square around the file's first place, as in a drawing.
- **`tilesOver`, `boxOfTile`, `isTile`, `nameOfTile`**: which tiles show a box, and what a tile shows.
- **`Kept`**: a table of finished tiles, compressed, that says which of them a change made wrong.
- **`featureOf`, `rewritten`, `edgesOf`, `pack`** and the types of shapes, for a fragment that reads or writes features itself.

## Requires

- The storage of a Durable Object with SQLite (`ctx.storage.sql`).
- `@statewalker/webrun-files`, the interface of the storages that files lie in.
- `@mapbox/vector-tile`, `@maplibre/vt-pbf` and `pbf` for the format of the tiles, and `lineclip` to cut shapes at a tile's edge.

## Use

```ts
import { back, there, turnsOf, WORLD } from "@statewalker/geo.shape-tiles";

const [x, y] = there(WORLD, [2.3376, 48.8606]); // where the Louvre lies on the square
back(WORLD, x, y); // [2.3376, 48.8606]

// what is done to one file comes one after another, whichever fragment does it
await turnsOf(workspace).take("resource://notes/houses.geojson", () => save());
```

A server part keeps a file by extending the tables:

```ts
class Layer extends ShapeTables {
  constructor(ctx: Held) {
    super(ctx, { world: true });
  }
}
```

## Architecture

```
file ──pieces──▶ Features ──▶ features (text) ─┐
                                               ├─▶ Cutter ──▶ tile ──▶ Kept ──▶ page
                 featureOf ─▶ shapes + cells ──┘                        ▲
change ──▶ the shape's old and new edges ──▶ the tiles over them ─wrong─┘
```

- **The file is never whole in memory.** `Features` finds where each feature begins and ends in the bytes, and every feature's text is kept as it was written. What nobody changed is written back as it was. One shape has 1.9 MB at most, and the text is UTF-8: a file that is otherwise is refused with the reason.
- **Places are whole numbers on a fine square**, packed as the way from one to the next, which takes a few bytes each.
- **Cells say where a shape is.** A Durable Object's SQLite has no index of places. A shape stands in the one to four cells that are about as large as it is, and the cells are numbered so that all those inside a larger one follow one another. Looking into an area is then a few ranges of an ordinary index.
- **Tiles far out are made of the four below them**, as cutting them from all shapes would take longer than an instance has. While that is being done, the page gets a rough tile of the largest shapes and a sample of the others, and is told when the full one is there. Areas smaller than a pixel are summed up into small squares, so that a town does not vanish from afar.
- **Tiles can carry the value of one property** of each shape, for colors by it. They are kept for the eight properties asked for last.
- **A change drops exactly the tiles** that showed the shape before or show it now, and names those that somebody asked for, so that open pages ask for them again.

## Test

- `tests/shapes.test.ts`: where places lie on the square, that a packed shape comes back as it was, that whatever touches a cell is found by it, that a file cut anywhere gives the same features, and what a tile says of its shapes.
- `tests/tables.test.ts`, over a real SQLite: that making tiles comes to an end, what can't be read, and a file that two write at once.
- The tables are also tested where they are used, on Node and inside workerd: in [`org.statewalker.geo-layers`](../../fragments/org.statewalker.geo-layers) and [`org.statewalker.drawing`](../../fragments/org.statewalker.drawing).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Shared code**, beside the layers: a library that several fragments are built with; it knows nothing of the platform.

- Builds on: nothing.
- Used by: [`org.statewalker.drawing`](../../fragments/org.statewalker.drawing), [`org.statewalker.geo-layers`](../../fragments/org.statewalker.geo-layers).
<!-- layer:end -->
