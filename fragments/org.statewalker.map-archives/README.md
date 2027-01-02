# @statewalker/fragment.map-archives

Base maps that a server keeps for itself: regions of the map of the world, with their streets, places, water and land. A person names a country or a town, or draws an area, sees how large it is, and downloads it once. From then on the server gives the tiles, the fonts, the icons and the styles to every page, and no page asks any other server. All users of the server share one copy.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.map-archives/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `show` | Base Maps | read |  |  |
| `list` | List Base Maps | read | agent, mcp |  |
| `find-area` | Find an Area | read | agent, mcp |  |
| `plan` | Plan a Base Map | write | agent, mcp | `no-area`, `no-box`, `too-large`, `empty`, `no-source`, `no-store`, `not-allowed`, `keepers-source` |
| `download` | Download a Base Map | write | agent, mcp | `no-area`, `no-box`, `too-large`, `empty`, `no-source`, `no-store`, `not-allowed`, `keepers-source`, `exists` |
| `remove` | Delete a Base Map | write | agent, mcp | `not-found`, `not-a-keeper`, `nobody-to-ask` |

**View types**

`org.statewalker.map-archives/base-maps`

**Menu items and keys**

- View: Base Maps (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.map-archives/base-maps` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.map-archives/source` | `""` | Map of the world (string, group `org.statewalker.map-archives/base-maps`) |
| `org.statewalker.map-archives/assets` | `""` | Fonts and icons (string, group `org.statewalker.map-archives/base-maps`) |

**Halves**

- Server part (its fragment instance): `drawn`, `list`, `areas`, `may`, `plan`, `download`, `remove`, `told`, `fetch`.
- Client half (`../client/client.tsx`): the components `BaseMaps`.
- Host bindings (its server part's context): `ctx.bigFiles`, `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- **`plan`** says how many tiles and bytes an area would be, without downloading it. It reads the table of contents of the map of the world only, which takes a second or two.
- **`download`** is a job. It copies the tiles of the area, byte for byte, into one PMTiles file in the store for big files, 16 MiB at a time: a server that stops goes on where it was. The first download brings the fonts and icons too, with their licenses. A download that fails or is cancelled leaves nothing of the region behind.
- **How near one can look** is the detail of a region: 6 shows countries and large cities, 10 towns and main roads, 12 villages, 14 streets and houses, 15 each building. The greater Paris area at 14 is 66 MB, the whole world at 6 is 45 MB, France at 14 is 4.5 GB. One region has a million tiles at the most.
- **Who may what.** Everybody who may open the application sees the maps. People whom a keeper of the server trusts add regions; visitors add none. Only a keeper deletes one, and is asked first. Where nobody keeps the server, as in a browser tab, the application's owner does.
- **`find-area`** knows countries, regions and towns with more than 10,000 people, by their names in English, German, French and Russian. It asks no server, and knows no streets or addresses.
- **The view** (View › Base Maps) has the map of the world, where a place is found or an area is drawn, and the list of the regions with the progress of those on their way.
- **The settings** `source` and `assets` name other addresses for the map of the world (a PMTiles file with the layers of Protomaps) and for the fonts and icons. Both are the settings of the application's owner, and are taken from a keeper of the server alone, as all its users share what comes from there. What an editor of the application writes into its workspace's settings is not asked.
- A region never changes. Newer data is another download: it is drawn as soon as it is here, and the old region can be deleted then.
- **The routes** of the fragment, for a page's own map: `styles/<rev>/<flavor>/<language>.json`, `tiles/<rev>/<z>/<x>/<y>`, `fonts/…`, `sprites/…` and `licenses/…`. `rev` changes with the regions, so that a page may keep what it was given. Several regions are one map: the nearest look wins, and a place that none has is drawn from the tile above it.
- **`./map`**, for the client half of another fragment: `mapIn` makes a MapLibre map that asks through the page's connection, `baseStyle` the style for it, over the outline of the land, and `onLook` tells when the page turns dark or changes its language.

### What must be shown

The data is OpenStreetMap's, under the Open Database License: `drawn().credits` ("© OpenStreetMap contributors · Protomaps") has to stand on every map. The view does it, and so does [maps](../org.statewalker.maps). The fonts are Noto Sans (Open Font License) and the icons are Tangram's (MIT).

## Requires

- A store for big files (`bindings: { bigFiles: true }`): a folder on Node, CellB and workerd, R2 on Cloudflare, the browser's own storage in a tab. Without one, the commands answer `no-store`.
- `L10n` for its texts, `Views` for its view, `system.jobs` to follow a download, `system.workbench` for the question before a region is deleted.
- While a region is planned or downloaded, the network: `build.protomaps.com` and `protomaps.github.io`, or `data.source.coop` where a browser tab is the host.
- `@protomaps/basemaps` for the styles and `pmtiles` to read the files (both BSD 3-Clause), MapLibre GL in the page (BSD 3-Clause). Areas and the outline of the land are made from Natural Earth, which is in the public domain, by `scripts/make-areas.ts`.

## Use

```ts
const { bytes, tiles } = await app.run(PlanRegion, { area: "Paris", detail: 14 }); // 66 MB, 2,689 tiles
const { job } = await app.run(DownloadRegion, { area: "Paris", detail: 14 });
// when the job is over
await app.run(ListRegions); // { regions: [{ name: "Paris", state: "ready", … }], add: true, remove: true }
```

In the client half of another fragment:

```ts
import { baseStyle, flavorOf, languageOf, mapIn } from "@statewalker/fragment.map-archives/map";

// `drawn` comes from the adapter `BaseMaps`, in the data of the fragment's own view
const style = await baseStyle(context, drawn, flavorOf(), languageOf());
const map = mapIn(context, element, style, { center: [2.35, 48.86], zoom: 12 });
```

## Test

- `plan.test.ts`: which tiles an area has, the plan of a small world made by the test, and areas found by name in four languages.
- `app.test.ts`, on Node and inside workerd: a region is planned, downloaded and drawn while the world is out of reach, its tiles are the source's byte for byte, two applications of a server share it, a cancelled download leaves nothing, and only a keeper deletes one.
- `contract.test.ts` and `l10n.test.ts`: the contract stands alone, and every text is there in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.jobs`](../system.jobs), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.maps`](../org.statewalker.maps), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
