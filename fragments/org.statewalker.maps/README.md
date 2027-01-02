# @statewalker/fragment.maps

Maps with places and layers of shapes on them, as files that people and agents change together. A map is a small text file, `<name>.map.json`. It opens as a real map with streets and names, which the server draws from its own base maps, so nothing is asked from anybody else's server. A layer is a GeoJSON file of the project, such as the houses of a town, with colors by what the file says of each. A Markdown note shows a map in its text, and a click changes it there.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.maps/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `new` | New Map… | write | agent, mcp | `not-a-map`, `no-area`, `no-at`, `too-many`, `no-file`, `bad-layer`, `too-many-layers`, `exists`, `no-name` |
| `read` | Read a Map | read | agent, mcp | `not-found`, `not-a-map`, `unreadable` |
| `change` | Change a Map | write | agent, mcp | `not-found`, `not-a-map`, `unreadable`, `no-area`, `no-at`, `too-many`, `no-file`, `bad-layer`, `too-many-layers` |

**View types**

`org.statewalker.maps/editor`, `org.statewalker.maps/note`

**Menu items and keys**

- File: New Map… (`new`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.maps/editor` | resource | ..map.json | `editor` |
| `org.statewalker.maps/note` | resource | ..map.json | `inline` |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Client half (`../client/client.tsx`): the components `MapEditor`, `MapNote`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `org.statewalker.map-archives/base-maps` (adapter), `org.statewalker.geo-layers/layers` (adapter)
<!-- provides:end -->

- **`new`** makes a map. `area` is a country, a region or a town that it shows, in place of a center and a zoom. Without a file it asks for the name and opens the map: File › New Map.
- **`change`** sets what is named and leaves the rest: `put` adds places, or changes those whose `id` is there, and `remove` takes some away. An empty text takes a title, a name, a description or a color away. The answer's `undo` is the change that takes it back.
- **The editor.** A drag looks elsewhere and the wheel comes closer. With the pin in the hand (`P`), a press puts a place on the map and asks for its name. A click on a place shows its name, its description and its color, a drag moves it, and Delete takes it away. Undo and Redo work on what was changed in this page. "Start Here" keeps the view as what the map opens with.
- **Layers** (`L`): the panel adds a GeoJSON file of the project, colors it by one of its properties with a legend, hides it, orders it, and takes it off the map. Few kinds have a color each, many numbers go from light to dark. A click on a shape shows what the file says about it. When somebody changes the file, every open page shows it. `new` and `change` take `layers` too, and the file has to be there.
- Who may not read a layer's file sees the map without it, and why.
- **With the keys**: Tab goes from place to place, the arrow keys move the map, `+` and `-` zoom, and with the pin in the hand Enter puts a place in the middle.
- **In a note**, `![Our trip](trip.map.json)` is a picture of the map, made in the page once it is seen, so that a note may have many of them. A click puts the editor in its place. Done, Escape or a click in the text brings the picture back.
- **The looks**: as the page (light or dark), light, dark, white, gray, black.
- Without any base map on the server, only the outline of the land is seen, and the editor says where to get one.

### The file

```json
{
  "map": 1,
  "title": "Three days in Paris",
  "center": [2.325, 48.86],
  "zoom": 12.5,
  "places": [
    {"id":"tower","at":[2.2945,48.8584],"name":"Eiffel Tower","text":"Tickets for 10:30."},
    {"id":"louvre","at":[2.3376,48.8606],"name":"Louvre","color":"#2f6fd0"}
  ],
  "layers": [{"id":"houses","file":"../data/houses.geojson","by":"use","opacity":0.8}]
}
```

Coordinates are longitude, then latitude, in degrees. Only `at` of a place has to be there, and an empty file is a map of the world. What the fragment does not know stays in the file. A map has at most 2,000 places and 30 layers. A layer's `file` is a path from the map's own folder, or an address (`resource://…`) in another project.

## Requires

- [map-archives](../org.statewalker.map-archives) (`BaseMaps`, and its `./map` in the page): the base maps, and areas by their names.
- [geo-layers](../org.statewalker.geo-layers) (`GeoLayers`): the layers' tiles, and what their files say.
- `FileContent` and `Access` (`system.files`), to read and write the files as their caller may.
- `L10n` for its texts, `Workbench` to ask for a name and `HelpSource` for its help page.
- MapLibre GL draws the map, in a browser with WebGL.

## Use

```ts
const file = "resource://notes/trip.map.json";
await app.run(NewMap, {
  file,
  area: "Paris",
  places: [{ id: "tower", at: [2.2945, 48.8584], name: "Eiffel Tower" }],
});
const { undo } = await app.run(ChangeMap, { file, put: [{ at: [2.3376, 48.8606], name: "Louvre" }] });
await app.run(ChangeMap, { file, ...undo }); // only the tower is left
```

## Test

- `map-file.test.ts`: what a file may leave out, why another is no map, and that the undo of each change takes it back while unknown fields stay.
- `app.test.ts`, on Node and inside workerd: a map made of a town and changed, twenty changes at once, somebody who may only read, layers that are put on a map, and the editor that follows its file.
- `layers.test.ts`: the colors of a property's values, and which tiles the page asks for again after a change.
- `contract.test.ts` and `l10n.test.ts`: the contract stands alone, and every text is there in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.geo-layers`](../org.statewalker.geo-layers), [`org.statewalker.map-archives`](../org.statewalker.map-archives), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
