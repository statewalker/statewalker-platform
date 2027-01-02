# @statewalker/fragment.geo-layers

GeoJSON files, tables and files of map tiles of a project as layers of its maps. A file of 100,000 houses is on the map within seconds, near and far, and when somebody changes one house every open page shows it at once. Agents ask such a file what lies near a place or has some property, and change its shapes, without reading the file themselves. A CSV file with coordinates is a layer as it is, and so is the answer of a SQL query. Tiles that somebody made already, in a PMTiles or MBTiles file, are shown out of the file.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.geo-layers/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `describe` | Describe a Map Layer | read | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading`, `no-engine`, `no-places`, `no-answer`, `too-many-rows`, `not-yours`, `no-tiles` |
| `find` | Find Shapes of a Map Layer | read | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading`, `no-engine`, `no-places`, `no-answer`, `too-many-rows`, `not-yours`, `no-tiles`, `too-many`, `only-tiles` |
| `change` | Change Shapes of a Map Layer | write | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading`, `no-engine`, `no-places`, `no-answer`, `too-many-rows`, `not-yours`, `no-tiles`, `an-answer`, `only-tiles`, `no-shape`, `bad-shape` |
| `undo` | Undo in a Map Layer | write | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading`, `no-engine`, `no-places`, `no-answer`, `too-many-rows`, `not-yours`, `no-tiles`, `an-answer`, `only-tiles` |
| `redo` | Redo in a Map Layer | write | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading`, `no-engine`, `no-places`, `no-answer`, `too-many-rows`, `not-yours`, `no-tiles`, `an-answer`, `only-tiles` |
| `turn-tiles` | MBTiles to PMTiles | write | agent, mcp | `not-found`, `no-tiles`, `not-mbtiles`, `not-pmtiles`, `exists`, `no-jobs` |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.geo-layers/layers` | workspace | any |  |
| `org.statewalker.geo-layers/files` | workspace | any |  |
| `system.files/moves` | workspace | any |  |
| `org.statewalker.geo-layers/tile-jobs` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `keyOf`, `start`, `answered`, `moved`, `dropped`, `fileOf`, `fetch`, `at`, `expects`, `begin`, `more`, `end`, `wrong`, `page`, `filed`, `toWrite`, `alarm`, `describe`, `find`, `edit`, `undo`, `tile`.
- Host bindings (its server part's context): `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter)
<!-- provides:end -->

- **`describe`** says how many points, lines and areas a file has, where they lie, and which properties they have. With `property` it says that property's values too: the most frequent ones, the least, the largest, and limits between numbers for colors.
- **`find`** answers the shapes that touch a box, lie within some meters of a place (the nearest first), have some properties or contain a text. All that is asked for has to be so. 20 come at a time, 200 at most.
- **`change`** adds, changes and removes up to 1,000 shapes, all of it or none. Properties that are not named stay. `undo` and `redo` take the caller's own last change back and forth, and leave what others changed since.
- **Tables and queries are layers** where the application has [`org.statewalker.sql-tables`](../org.statewalker.sql-tables): a data file (`.csv`, `.tsv`, `.xlsx`, `.parquet`, `.jsonl`, `.arrow`), or a `.sql` file that asks the database or the data files of its folder.
  - The places are two columns, `longitude` and `latitude` (also `lon` or `lng`, `lat`, or `x` and `y` in degrees), or one of GeoJSON (`geojson`, `geometry`, `geom`, `shape`). The other columns are the shapes' properties. A row without a place is left out.
  - `params` gives values for the names a query leaves open: `where kind = $kind`. A name without a value is `NULL`, so `where $kind is null or kind = $kind` shows all at first. A text from a field needs its type to be compared with a number or a date: `$least::int`.
  - The answer is kept, for everybody, and asked anew when one of its files changes. It has 100,000 shapes and 20 MB at most. Of one file 40 answers are kept, each of other values, and up to 200 that somebody used in the last ten minutes.
  - Who may not read every file of an answer gets none of it. It is not changed here: change the files. Data that a script makes are not asked yet; save them as a file.
- **Files of map tiles are layers** too: `.pmtiles`, and `.mbtiles`, which is a SQLite database. They hold vector tiles or pictures (PNG, JPEG, WebP), and may be as large as their storage takes: a tile is read out of the file by ranges when a map asks for it, and nothing is copied. A tile has 4 MB at most. `describe` says their zooms and layers. They have no shapes to find or to change.
- **`turn-tiles`** writes an MBTiles file again as PMTiles, beside it, as a job. The new file is smaller, and each tile of it takes fewer requests. The explorer offers it on `.mbtiles` files. 500,000 tiles are the most, and a file that exists is not replaced.
- **`GeoLayers.open(file, params?)`** gives another fragment the address of a layer's tiles, `GeoLayers.question(file)` the names a query leaves open and the files it reads, and `LayerChanged` tells which tiles a change made wrong.
- **Tiles**: `GET <runtime>/fragments/org.statewalker.geo-layers/tiles/<key>/<z>/<x>/<y>[/<property>]` answers a vector tile (MVT) as all maps of the web number them, down to zoom 16. Its layers are `f0` (areas), `l0` (lines), `g0` (points) and `t0` (names). A shape has its `id`, `v` with the value of the property in the address, and `c`, `o`, `w` where the file gives colors (simplestyle). Those of a file of tiles are as the file has them.
- **The file stays the original.** A change is in it at once, or some seconds after the last change for a file of more than 2 MB. What a program outside writes is taken over when the layer is used next, and is never overwritten.
- **Who may not read the file** gets neither its tiles nor its properties, and who may not write it changes nothing.

Coordinates have to be longitudes and latitudes (WGS 84), as GeoJSON wants them. A file has 1.2 GB at most, which is about five million houses, a single shape 1.9 MB, and its text is UTF-8.

## Requires

- [`geo.shape-tiles`](../../packages/geo.shape-tiles): the tables, the tiles and the reading of the files.
- [`geo.tile-archives`](../../packages/geo.tile-archives): the reader of PMTiles and MBTiles files.
- `FileContent` and `Access` (`system.files`), to read and write the files as their caller may.
- `L10n` for its texts.
- `SqlAnswers` ([`org.statewalker.sql-tables`](../org.statewalker.sql-tables)), where the application has it, for tables and queries. Without it, or on a host without DuckDB, they say so and GeoJSON files work all the same.
- A server part with SQLite, one instance for each file.

## Use

```ts
const file = "resource://notes/houses.geojson";
await app.run(DescribeLayer, { file, property: "use" }); // { count: 100000, values: { most: [...] } }

const { shapes } = await app.run(FindShapes, {
  file,
  near: { at: [2.3376, 48.8606], meters: 200 },
  where: [{ property: "floors", min: 5 }],
});
await app.run(ChangeShapes, { file, put: [{ id: shapes[0].id, properties: { use: "school" } }] });
await app.run(UndoShapes, { file });

// "select * from cafes where kind = $kind", beside cafes.csv
await app.run(FindShapes, { file: "resource://notes/some.sql", params: { kind: "bar" } });

// writes resource://notes/town.pmtiles
await app.run(TurnTiles, { file: "resource://notes/town.mbtiles" });
```

## Test

- `app.test.ts`, on Node, inside workerd and as a built archive: what a file is said to hold, shapes found by area, place, property and text, tiles with and without a property, changes that are made whole or not at all and taken back, files changed or moved from outside, a stranger who sees nothing, and many shapes seen near and far.
- `asked.test.ts`, on Node with DuckDB: a CSV file and a query as layers, the values of a query, files that changed or moved, why there are no shapes, and a member who may not read one of the files.
- `tiles.test.ts`, on the same hosts: vector tiles and pictures of MBTiles files that SQLite wrote (`generate-tiles.ts`), a stranger who sees none, a file that moved or was written anew, broken ones, and one that is turned into PMTiles.
- `contract.test.ts` and `l10n.test.ts`: the contract stands alone, and every text is there in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), [`geo.shape-tiles`](../../packages/geo.shape-tiles), [`geo.tile-archives`](../../packages/geo.tile-archives), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`org.statewalker.maps`](../org.statewalker.maps), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
