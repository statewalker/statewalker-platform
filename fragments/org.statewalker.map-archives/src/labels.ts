// What the view says, in English: its translations are the texts `view.<name>`.

export const LABELS = {
  title: "Base maps",
  intro:
    "Regions of the map of the world, kept on this server: maps are drawn from them, and ask no other server.",
  none: "No region is here yet. Find a place or draw an area on the map, and download it. The whole world from afar is a good first one: it shows countries and large cities everywhere.",
  world: "Plan the whole world from afar",
  find: "Country, region or town",
  draw: "Draw an area",
  drawing: "Drag over the map",
  name: "Name",
  detail: "Detail",
  "detail.6": "Countries, large cities",
  "detail.10": "Towns, main roads",
  "detail.12": "Villages, roads",
  "detail.14": "Streets, houses",
  "detail.15": "Each building",
  size: "{size}, {tiles} tiles, data of {made}, from {from}",
  measuring: "Measuring…",
  here: '"{name}" has all of this already.',
  download: "Download",
  loading: "{done}% of {size}",
  waiting: "Starting… The first time, fonts and icons come along.",
  area: "region, {country}",
  cancel: "Cancel",
  remove: "Delete",
  show: "Show on the map",
  region: "{size} · {detail} · {made}",
  visitor:
    "Only people whom a keeper of this server trusts add base maps. Ask one to trust you, in Settings > People.",
  credits: "© OpenStreetMap contributors",
  map: "Map of the world",
} as const;
export type Label = keyof typeof LABELS;
