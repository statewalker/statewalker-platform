# @statewalker/fragment.geo-layers

GeoJSON files of a project as layers of its maps. A file of 100,000 houses is on the map within seconds, near and far, and when somebody changes one house every open page shows it at once. Agents ask such a file what lies near a place or has some property, and change its shapes, without reading the file themselves.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.geo-layers/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `describe` | Describe a Map Layer | read | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading` |
| `find` | Find Shapes of a Map Layer | read | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading`, `too-many` |
| `change` | Change Shapes of a Map Layer | write | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading`, `no-shape`, `bad-shape` |
| `undo` | Undo in a Map Layer | write | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading` |
| `redo` | Redo in a Map Layer | write | agent, mcp | `not-found`, `not-a-layer`, `unreadable`, `too-large`, `reading` |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.geo-layers/layers` | workspace | any |  |
| `org.statewalker.geo-layers/files` | workspace | any |  |
| `system.files/moves` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `keyOf`, `moved`, `dropped`, `fileOf`, `fetch`, `at`, `begin`, `more`, `end`, `wrong`, `page`, `filed`, `stamp`, `toWrite`, `alarm`, `describe`, `find`, `edit`, `undo`, `tile`.

**Requires**

`system.l10n/api` (adapter)
<!-- provides:end -->

- **`describe`** says how many points, lines and areas a file has, where they lie, and which properties they have. With `property` it says that property's values too: the most frequent ones, the least, the largest, and limits between numbers for colors.
- **`find`** answers the shapes that touch a box, lie within some meters of a place (the nearest first), have some properties or contain a text. All that is asked for has to be so. 20 come at a time, 200 at most.
- **`change`** adds, changes and removes up to 1,000 shapes, all of it or none. Properties that are not named stay. `undo` and `redo` take the caller's own last change back and forth, and leave what others changed since.
- **`GeoLayers.open(file)`** gives another fragment the address of a layer's tiles, and `LayerChanged` tells which tiles a change made wrong.
- **Tiles**: `GET <runtime>/fragments/org.statewalker.geo-layers/tiles/<key>/<z>/<x>/<y>[/<property>]` answers a vector tile (MVT) as all maps of the web number them, down to zoom 16. Its layers are `f0` (areas), `l0` (lines), `g0` (points) and `t0` (names). A shape has its `id`, `v` with the value of the property in the address, and `c`, `o`, `w` where the file gives colors (simplestyle).
- **The file stays the original.** A change is in it at once, or some seconds after the last change for a file of more than 2 MB. What a program outside writes is taken over when the layer is used next, and is never overwritten.
- **Who may not read the file** gets neither its tiles nor its properties, and who may not write it changes nothing.

Coordinates have to be longitudes and latitudes (WGS 84), as GeoJSON wants them. A file has 500 MB at most, a single shape 1.9 MB, and its text is UTF-8.

## Requires

- [`geo.shape-tiles`](../../packages/geo.shape-tiles): the tables, the tiles and the reading of the files.
- `FileContent` and `Access` (`system.files`), to read and write the files as their caller may.
- `L10n` for its texts.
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
```

## Test

- `app.test.ts`, on Node, inside workerd and as a built archive: what a file is said to hold, shapes found by area, place, property and text, tiles with and without a property, changes that are made whole or not at all and taken back, files changed or moved from outside, a stranger who sees nothing, and many shapes seen near and far.
- `contract.test.ts` and `l10n.test.ts`: the contract stands alone, and every text is there in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`geo.shape-tiles`](../../packages/geo.shape-tiles), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`org.statewalker.maps`](../org.statewalker.maps), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
