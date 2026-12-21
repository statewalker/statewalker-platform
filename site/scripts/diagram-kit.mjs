// The diagram kit: one look for every architecture diagram of the platform's docs. Plain Node, no
// dependencies. A diagram script imports it, places parts on the canonical lanes (GRID), joins them
// with arrows of one style per interaction kind, and writes the SVG with `writeSvg`.
//
// The rules it encodes (docs/guide/WRITING.md, docs/guide/legend.md):
// - one colour pair and one glyph per kind of part (KINDS, GLYPHS);
// - one arrow style per kind of interaction (ARROWS);
// - one layout: five lanes left to right, Clients | Edge | App runtime | Server parts | Host
//   services (GRID, LANES), so a detailed diagram keeps the overview's places and only adds detail;
// - parts outside a diagram's focus stay in place, dimmed (`{ dim: true }`, `dimmed(...)`).
//
// site/scripts/diagrams.mjs (the diagrams of docs/architecture.md) builds on the same primitives.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ---- colours ------------------------------------------------------------------------------------

/**
 * One colour triple per kind of part: `fill` (the box), `stroke` (its frame, its glyph) and
 * `label` (its title). The same in every diagram; the legend lists them.
 */
export const KINDS = {
  /** a page, an AI agent or MCP client, a program */
  client: { fill: "#e8f0fe", stroke: "#3367d6", label: "#1d4fb8", name: "Client" },
  /** the one HTTP entry: checks the caller's Biscuit token */
  edge: { fill: "#eef0f3", stroke: "#6b7280", label: "#374151", name: "Edge" },
  /** the app runtime: its lane, and its own machinery (the RPC link, the loaded worker) */
  runtime: { fill: "#f3effd", stroke: "#6d4fd1", label: "#5236b8", name: "Runtime machinery" },
  /** a view type, a view object, the view hub */
  view: { fill: "#e0f2f6", stroke: "#0e7490", label: "#0b5c72", name: "View" },
  /** a command (and its menu items) */
  command: { fill: "#fbeafd", stroke: "#a21caf", label: "#86198f", name: "Command" },
  /** an adapter: a fragment's gateway, or a provider on a handle */
  adapter: { fill: "#e3f5ef", stroke: "#1a8263", label: "#11664c", name: "Adapter" },
  /** the runtime's registry of contributions by token; the host's catalog */
  registry: { fill: "#fbf4d6", stroke: "#8a6d00", label: "#6b5400", name: "Registry · catalog" },
  /** a fragment's server part: its main instance, a Durable Object or a facet */
  server: { fill: "#fff3df", stroke: "#b86e0b", label: "#8f5306", name: "Server part (DO)" },
  /** a keyed instance: one more Durable Object of the same fragment per key (double frame) */
  keyed: { fill: "#ffe6bf", stroke: "#b86e0b", label: "#8f5306", name: "Keyed instance" },
  /** a Workflow, run by the host's engine */
  workflow: { fill: "#fdebef", stroke: "#bb3b63", label: "#982c4e", name: "Workflow" },
  /** storage: SQLite, key-value, files */
  storage: { fill: "#eef2f6", stroke: "#475569", label: "#334155", name: "Storage" },
  /** the archive store: the fragments' code, by hash */
  archive: { fill: "#f5eee4", stroke: "#7c5a2e", label: "#5e4320", name: "Archive store" },
  /** another fragment's part (always drawn dashed) */
  other: { fill: "#fafafa", stroke: "#52525b", label: "#3f3f46", name: "Other fragment" },
  /** the contract, `api.ts` */
  contract: { fill: "#f4f4f5", stroke: "#52525b", label: "#3f3f46", name: "Contract (api.ts)" },
};
/** The earlier name of `workflow` (site/scripts/diagrams.mjs). */
KINDS.engine = KINDS.workflow;

/** The order the legend lists the parts in. */
export const PART_KINDS = [
  "client",
  "edge",
  "view",
  "command",
  "adapter",
  "registry",
  "runtime",
  "server",
  "keyed",
  "storage",
  "workflow",
  "archive",
  "other",
  "contract",
];

export const INK = "#1f2430";
/** Plain lines and arrowheads: gray, so they don't compete with the parts. */
export const WIRE = "#9aa1ab";
export const MUTED = "#4b5563";
export const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const MONO = "ui-monospace, 'JetBrains Mono', Menlo, Consolas, monospace";

// ---- arrows -------------------------------------------------------------------------------------

/**
 * One style per kind of interaction. `color` ties it to the lane it concerns, `dash` tells it
 * apart without colour, `both` draws a head at each end (a two-way exchange).
 */
export const ARROWS = {
  /** A2UI: surface updates to a client, its actions back */
  a2ui: { color: "#0e7490", width: 1.7, dash: "", both: true, name: "A2UI surface and actions" },
  /** HTTP, MCP or the JSON API: a request from a client or program */
  http: { color: "#3367d6", width: 1.6, dash: "", both: false, name: "HTTP · MCP · JSON API" },
  /** an in-process call inside the app runtime (an action runs a command, a command an adapter) */
  call: { color: "#4b5563", width: 1.3, dash: "", both: false, name: "In-process call" },
  /** a lookup in the registry by typed token: `ctx.get(Token)` */
  lookup: {
    color: "#8a6d00",
    width: 1.4,
    dash: "2 3",
    both: false,
    name: "Registry lookup ctx.get",
  },
  /** RPC to a server part, as the call's caller (the envelope) */
  rpc: { color: "#b86e0b", width: 1.9, dash: "", both: false, name: "RPC, as the caller" },
  /** an event or a typed change: `ctx.emit`, `changed(Token)`, `publish` */
  emit: { color: "#6d4fd1", width: 1.4, dash: "6 4", both: false, name: "Event · change emitted" },
  /** a Workflow started (`ctx.jobs.start`) and its steps calling back (`env.server`) */
  workflow: {
    color: "#bb3b63",
    width: 1.5,
    dash: "8 3 2 3",
    both: true,
    name: "Workflow start · callback",
  },
  /** code loaded from the archive store (a runtime half, a server part) */
  load: { color: "#7c5a2e", width: 1.8, dash: "1 4", both: false, name: "Code loading" },
  /** a plain connector: a part uses or holds another (its storage), data read (the catalog) */
  plain: { color: WIRE, width: 1.3, dash: "", both: false, name: "Connector" },
};

/** The order the legend lists the arrows in. */
export const ARROW_KINDS = [
  "a2ui",
  "http",
  "call",
  "lookup",
  "rpc",
  "emit",
  "workflow",
  "load",
  "plain",
];

const markerId = (kind, start) =>
  kind === "plain" ? (start ? "as" : "a") : `${start ? "as" : "a"}-${kind}`;

/** The arrowheads every diagram defines (one per arrow kind and direction). */
export function markerDefs() {
  return Object.entries(ARROWS)
    .map(
      ([kind, a]) =>
        `<marker id="${markerId(kind, false)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="${a.color}"/></marker>` +
        `<marker id="${markerId(kind, true)}" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M10 0 L0 5 L10 10 z" fill="${a.color}"/></marker>`,
    )
    .join("");
}

// ---- glyphs -------------------------------------------------------------------------------------

/**
 * One glyph per kind of part, as the nodes of a 24×24 stroked icon. Drawn in the kind's stroke
 * colour, in the top-right corner of a part and before a lane's title. The puzzle (other) is
 * Lucide's (ISC licence, lucide.dev); the rest are drawn for the kit.
 */
export const GLYPHS = {
  // a monitor
  client: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  // a shield
  edge: '<path d="M12 3 20 6v6c0 4.5-3.5 7.5-8 9-4.5-1.5-8-4.5-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  // a chip
  runtime:
    '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  // a window
  view: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 13h8M8 16h5"/>',
  // a prompt
  command: '<path d="m5 7 5 5-5 5"/><path d="M12 18h7"/>',
  // a plug
  adapter: '<path d="M9 2v5M15 2v5"/><path d="M6 7h12v4a6 6 0 0 1-12 0z"/><path d="M12 17v5"/>',
  // an index
  registry:
    '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/><circle cx="16.5" cy="16.5" r="0.6"/>',
  // a cube: one Durable Object
  server: '<path d="M12 2 21 7v10l-9 5-9-5V7z"/><path d="m3 7 9 5 9-5M12 12v10"/>',
  // two cubes: one Durable Object per key
  keyed:
    '<path d="M9 5 15 8.3v6.7L9 18.3 3 15V8.3z"/><path d="m3 8.3 6 3.4 6-3.4M9 11.7v6.6"/><path d="M15 3.5 21 7v7l-3 1.7"/>',
  // three steps
  workflow:
    '<circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M7.5 6h9M17.5 8.2l-4.3 7.6M6.5 8.2l4.3 7.6"/>',
  // a cylinder
  storage:
    '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  // a box
  archive:
    '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9"/><path d="M10 13h4"/>',
  // a puzzle piece (Lucide)
  other:
    '<path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/>',
  // a page with lines
  contract:
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',
};
GLYPHS.engine = GLYPHS.workflow;

/** A kind's glyph at (x, y), `size` pixels square, in the kind's stroke colour (or `color`). */
export function glyph(kind, x, y, size = 18, color = KINDS[kind].stroke) {
  return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[kind]}</g>`;
}

// ---- text ---------------------------------------------------------------------------------------

export const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The width of a line of text at `size`, roughly (code spans count as their characters). */
export const textWidth = (s, size = 12) => String(s).replace(/`/g, "").length * size * 0.55;

/** A line of text; `` `code` `` spans are set in the monospace font. */
export function line(x, y, s, { size = 12.5, weight = 400, fill = INK, anchor = "start" } = {}) {
  const parts = String(s).split("`");
  const spans = parts
    .map((p, i) =>
      i % 2 ? `<tspan font-family="${MONO}" font-size="${size - 1}">${esc(p)}</tspan>` : esc(p),
    )
    .join("");
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${spans}</text>`;
}
/** The kit's name for `line`. */
export const text = line;

// ---- parts --------------------------------------------------------------------------------------

/**
 * A part: a rounded box of its kind with a title and lines under it, the kind's glyph in its
 * top-right corner (`glyph: false` leaves it out). `dashed` for something optional or another
 * fragment's (`other` is always dashed), `dim` for a part outside the diagram's focus, `center`
 * to centre the text. A keyed instance gets a second frame behind it (one of many).
 */
export function part(x, y, w, h, kind, title, lines = [], opts = {}) {
  const { dashed = kind === "other", center = false, dim = false, glyph: withGlyph = true } = opts;
  const k = KINDS[kind];
  const tx = center ? x + w / 2 : x + 12;
  const anchor = center ? "middle" : "start";
  const dash = dashed ? ' stroke-dasharray="6 4"' : "";
  const behind =
    kind === "keyed"
      ? `<rect x="${x + 6}" y="${y - 6}" width="${w}" height="${h}" rx="10" fill="${k.fill}" stroke="${k.stroke}" stroke-width="1.2"${dash}/>`
      : "";
  const body = lines
    .map((l, i) => line(tx, y + 42 + i * 17, l, { size: 12, fill: MUTED, anchor }))
    .join("");
  const s =
    behind +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${k.fill}" stroke="${k.stroke}" stroke-width="1.5"${dash}/>` +
    (withGlyph ? glyph(kind, x + w - 24, y + 7, 16) : "") +
    line(tx, y + 22, title, { size: 13.5, weight: 650, fill: k.label, anchor }) +
    body;
  return dim ? dimmed(s) : s;
}

/** A part without a glyph, as site/scripts/diagrams.mjs draws them (title at y + 24, lines at y + 44). */
export function box(x, y, w, h, kind, title, lines = [], { dashed = false, center = false } = {}) {
  const k = KINDS[kind];
  const tx = center ? x + w / 2 : x + 14;
  const anchor = center ? "middle" : "start";
  const body = lines.map((l, i) => line(tx, y + 44 + i * 18, l, { fill: MUTED, anchor })).join("");
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${k.fill}" stroke="${k.stroke}" stroke-width="1.5"${dashed ? ' stroke-dasharray="6 4"' : ""}/>` +
    line(tx, y + 24, title, { size: 14, weight: 650, fill: k.label, anchor }) +
    body
  );
}

/** A container of parts: a white frame, dashed, its label in the top-left corner (or at the bottom). */
export function group(x, y, w, h, kind, label, sub, { bottom = false, dim = false } = {}) {
  const k = KINDS[kind];
  const ty = bottom ? y + h - (sub ? 36 : 16) : y + 24;
  const s =
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="#ffffff" stroke="${k.stroke}" stroke-width="1.5" stroke-dasharray="7 5"/>` +
    line(x + 16, ty, label, { size: 14.5, weight: 700, fill: k.label }) +
    (sub ? line(x + 16, ty + 19, sub, { size: 12, fill: MUTED }) : "");
  return dim ? dimmed(s) : s;
}

/** Wraps SVG content so it reads as outside the diagram's focus: kept in place, faded. */
export const dimmed = (content) => `<g opacity="0.32">${content}</g>`;

/** A numbered step badge, for sequences: a small circle in the arrow kind's colour. */
export function badge(n, x, y, kind = "call") {
  const c = ARROWS[kind].color;
  return (
    `<circle cx="${x}" cy="${y}" r="9" fill="${c}"/>` +
    `<text x="${x}" y="${y + 4}" font-size="11" font-weight="700" fill="#ffffff" text-anchor="middle">${esc(n)}</text>`
  );
}

/** A short note: muted lines, no frame. */
export const note = (x, y, lines, { size = 11.5, anchor = "start", fill = MUTED } = {}) =>
  (Array.isArray(lines) ? lines : [lines])
    .map((l, i) => line(x, y + i * (size + 5), l, { size, fill, anchor }))
    .join("");

// ---- arrows -------------------------------------------------------------------------------------

/**
 * An arrow along `points` ([[x, y], ...]) in the style of `kind` (ARROWS); a label at `at`
 * ([x, y]) on a white background. `both` overrides the kind's two-way heads, `dim` fades it.
 */
export function arrow(points, opts = {}) {
  const { label, at, anchor = "middle", kind = "plain", dim = false } = opts;
  const a = ARROWS[kind];
  const dashed = opts.dashed ?? false;
  const dash = a.dash || (dashed ? "5 4" : "");
  const both = opts.both ?? a.both;
  const color = opts.color ?? a.color;
  const d = points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
  let s = `<path d="${d}" fill="none" stroke="${color}" stroke-width="${a.width}"${dash ? ` stroke-dasharray="${dash}"` : ""}${kind === "load" ? ' stroke-linecap="round"' : ""} marker-end="url(#${markerId(kind, false)})"${both ? ` marker-start="url(#${markerId(kind, true)})"` : ""}/>`;
  if (label) s += tag(at[0], at[1], label, anchor);
  return dim ? dimmed(s) : s;
}

/** A label on a white background, so it reads over the lines it crosses. */
export function tag(x, y, label, anchor = "middle") {
  const lines = Array.isArray(label) ? label : [label];
  const w = Math.max(...lines.map((l) => l.replace(/`/g, "").length)) * 6.6 + 12;
  const h = lines.length * 16 + 6;
  const rx = anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x;
  const tx = anchor === "middle" ? x : anchor === "end" ? x - 6 : x + 6;
  return (
    `<rect x="${rx}" y="${y - 14}" width="${w}" height="${h}" rx="4" fill="#ffffff" fill-opacity="0.94"/>` +
    lines.map((l, i) => line(tx, y + i * 16, l, { size: 12, fill: INK, anchor })).join("")
  );
}

// ---- the grid -----------------------------------------------------------------------------------

/**
 * The canonical layout every guide diagram uses: five lanes, left to right, on a 1280-pixel-wide
 * canvas. A detailed diagram keeps them and their places; it only adds detail inside a lane (or
 * dims the lanes outside its focus). The app runtime's lane is split into three columns, 28 px
 * apart for the arrows between them: views (x 320), commands (x 496), adapters (x 672), each 148
 * wide; its registry is a band across the lane under them. Parts start at y 100; y 86 is the
 * corridor for arrows over the top of a lane.
 */
export const GRID = {
  width: 1280,
  /** the lanes' header row: their glyphs and titles */
  headerY: 20,
  headerH: 40,
  /** where parts start, under the header */
  top: 76,
  margin: 20,
};

/** The lanes, in order: id, title, kind (colour and glyph), x and width. */
export const LANES = [
  { id: "clients", title: "Clients", kind: "client", x: 20, w: 160 },
  { id: "edge", title: "Edge", kind: "edge", x: 195, w: 100 },
  { id: "runtime", title: "App runtime", kind: "runtime", x: 310, w: 520 },
  { id: "server", title: "Server parts", kind: "server", x: 845, w: 240 },
  { id: "host", title: "Host services", kind: "workflow", x: 1100, w: 160 },
];

/** A lane by id: { x, w, cx (its centre), right, title, kind }. */
export function lane(id) {
  const l = LANES.find((l) => l.id === id);
  if (!l) throw new Error(`no lane ${id}`);
  return { ...l, cx: l.x + l.w / 2, right: l.x + l.w };
}

/** `n` equal columns inside a lane, `pad` from its sides and `gap` apart: [{ x, w, cx }]. */
export function cols(id, n, { pad = 10, gap = 10 } = {}) {
  const l = lane(id);
  const w = (l.w - 2 * pad - (n - 1) * gap) / n;
  return Array.from({ length: n }, (_, i) => {
    const x = l.x + pad + i * (w + gap);
    return { x, w, cx: x + w / 2, right: x + w };
  });
}

/** The app runtime's three columns, by name. */
export function runtimeCols() {
  const [views, commands, adapters] = cols("runtime", 3, { gap: 28 });
  return { views, commands, adapters };
}

/** A lane's inner area, `pad` from its sides: { x, w, cx, right }. */
export function inner(id, pad = 10) {
  const l = lane(id);
  return { x: l.x + pad, w: l.w - 2 * pad, cx: l.cx, right: l.right - pad };
}

/**
 * The lane bands of a diagram `height` pixels tall: a tinted column per lane with its glyph and
 * title on top. `focus` (lane ids) dims the others; `subtitles` ({ id: text }) adds a line under
 * a title.
 */
export function lanes(height, { focus, subtitles = {} } = {}) {
  return LANES.map((l) => {
    const k = KINDS[l.kind];
    const y = GRID.headerY;
    const s =
      `<rect x="${l.x}" y="${y}" width="${l.w}" height="${height - y - GRID.margin}" rx="12" fill="${k.fill}" fill-opacity="0.35" stroke="${k.stroke}" stroke-opacity="0.35" stroke-width="1"/>` +
      `<rect x="${l.x}" y="${y}" width="${l.w}" height="${GRID.headerH}" rx="12" fill="${k.fill}" stroke="${k.stroke}" stroke-opacity="0.6" stroke-width="1"/>` +
      glyph(l.kind, l.x + 10, y + (subtitles[l.id] ? 6 : 11), 18) +
      line(l.x + 34, y + (subtitles[l.id] ? 20 : 25), l.title, {
        size: 13.5,
        weight: 700,
        fill: k.label,
      }) +
      (subtitles[l.id] ? line(l.x + 10, y + 34, subtitles[l.id], { size: 10.5, fill: MUTED }) : "");
    return focus && !focus.includes(l.id) ? dimmed(s) : s;
  }).join("");
}

// ---- the document -------------------------------------------------------------------------------

/** A whole SVG document: title and description for screen readers, the markers, a frame. */
export function svgDoc(w, h, title, desc, content) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d" font-family="${FONT}">` +
    `<title id="t">${esc(title)}</title><desc id="d">${esc(desc)}</desc>` +
    `<defs>${markerDefs()}</defs>` +
    `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="16" fill="#ffffff" stroke="#d4d8de"/>` +
    content +
    `</svg>\n`
  ).replace(/></g, ">\n<");
}

/** Writes `<dir>/<name>.svg`, creating the folder. */
export function writeSvg(dir, name, w, h, title, desc, content) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.svg`), svgDoc(w, h, title, desc, content));
  return join(dir, `${name}.svg`);
}
