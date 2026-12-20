// The architecture diagrams of docs/architecture.md, written as SVG into docs/diagrams/.
// Plain Node, no dependencies: `node site/scripts/diagrams.mjs`. Edit a diagram here, run it and
// commit the SVGs it writes; the page and the site show the files.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "../../docs/diagrams");

// ---- the look ---------------------------------------------------------------------------------

/** One colour pair (fill, stroke) per kind of part, the same in every diagram. */
const KINDS = {
  client: { fill: "#e8f0fe", stroke: "#3367d6", label: "#1d4fb8" },
  edge: { fill: "#eef0f3", stroke: "#6b7280", label: "#374151" },
  runtime: { fill: "#f3effd", stroke: "#6d4fd1", label: "#5236b8" },
  adapter: { fill: "#e3f5ef", stroke: "#1a8263", label: "#11664c" },
  server: { fill: "#fff3df", stroke: "#b86e0b", label: "#8f5306" },
  engine: { fill: "#fdebef", stroke: "#bb3b63", label: "#982c4e" },
  contract: { fill: "#f4f4f5", stroke: "#52525b", label: "#3f3f46" },
};
const INK = "#1f2430";
const MUTED = "#4b5563";
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, 'JetBrains Mono', Menlo, Consolas, monospace";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A line of text; `` `code` `` spans are set in the monospace font. */
function line(x, y, s, { size = 12.5, weight = 400, fill = INK, anchor = "start" } = {}) {
  const parts = String(s).split("`");
  const spans = parts
    .map((p, i) =>
      i % 2 ? `<tspan font-family="${MONO}" font-size="${size - 1}">${esc(p)}</tspan>` : esc(p),
    )
    .join("");
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${spans}</text>`;
}

/** A part: a rounded box with a title and lines under it. */
function box(x, y, w, h, kind, title, lines = [], { dashed = false, center = false } = {}) {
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

/** A container of parts: a lighter frame with its label in the top-left corner. */
function group(x, y, w, h, kind, label, sub, { bottom = false } = {}) {
  const k = KINDS[kind];
  const ty = bottom ? y + h - (sub ? 36 : 16) : y + 24;
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="#ffffff" stroke="${k.stroke}" stroke-width="1.5" stroke-dasharray="7 5"/>` +
    line(x + 16, ty, label, { size: 14.5, weight: 700, fill: k.label }) +
    (sub ? line(x + 16, ty + 19, sub, { size: 12, fill: MUTED }) : "")
  );
}

/** An arrow along `points`; a label at `at` ([x, y]) on a white background. */
function arrow(
  points,
  { label, at, anchor = "middle", dashed = false, both = false, color = INK } = {},
) {
  const d = points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
  const id = color === INK ? "a" : `a${color.slice(1)}`;
  let s = `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6"${dashed ? ' stroke-dasharray="5 4"' : ""} marker-end="url(#${id})"${both ? ` marker-start="url(#${id}s)"` : ""}/>`;
  if (label) s += tag(at[0], at[1], label, anchor);
  return s;
}

/** A label on a white background, so it reads over the lines it crosses. */
function tag(x, y, label, anchor = "middle") {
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

function svg(name, w, h, title, desc, content) {
  const colors = [INK];
  const markers = colors
    .map(
      (c) =>
        `<marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="${c}"/></marker>` +
        `<marker id="as" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M10 0 L0 5 L10 10 z" fill="${c}"/></marker>`,
    )
    .join("");
  const doc =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d" font-family="${FONT}">` +
    `<title id="t">${esc(title)}</title><desc id="d">${esc(desc)}</desc>` +
    `<defs>${markers}</defs>` +
    `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="16" fill="#ffffff" stroke="#d4d8de"/>` +
    content +
    `</svg>\n`;
  writeFileSync(join(out, `${name}.svg`), doc.replace(/></g, ">\n<"));
}

mkdirSync(out, { recursive: true });

// ---- 1. the parts and how they talk -------------------------------------------------------------

svg(
  "overview",
  960,
  740,
  "The parts of a StateWalker application and how they talk",
  "Clients (pages, AI agents and MCP clients, programs) reach the edge, which checks their token and passes them to the app runtime Durable Object. In the app runtime, view objects hold the UI state and serve it as A2UI; their actions run commands; views and commands use only adapters. Adapters call the fragment's server part, a Durable Object or a facet, over RPC with the caller's identity, and hear its events. The server part keeps storage and caches, reaches its keyed instances, and starts Workflows that the host's engine runs and that call back into it.",
  [
    // clients
    box(40, 24, 260, 70, "client", "Page (browser tab)", ["draws A2UI; React for custom parts"]),
    box(350, 24, 260, 70, "client", "AI agent · MCP client", ["commands as tools; views as A2UI"]),
    box(660, 24, 260, 70, "client", "Program", ["JSON API, OpenAPI, HTTP routes"]),
    arrow([
      [170, 94],
      [170, 124],
    ]),
    arrow([
      [480, 94],
      [480, 124],
    ]),
    arrow([
      [790, 94],
      [790, 124],
    ]),
    box(
      40,
      124,
      880,
      46,
      "edge",
      "Edge: the one HTTP entry, checks the caller's Biscuit token",
      [],
      {
        center: true,
      },
    ),
    arrow([
      [480, 170],
      [480, 206],
    ]),
    tag(488, 192, "requests · live A2UI connections, for a known caller", "start"),
    // the app runtime
    group(
      20,
      206,
      920,
      262,
      "runtime",
      "App runtime · one Durable Object per user and application",
      "Loads the fragments; one registry of their contributions by typed token; authorizes every call",
    ),
    box(40, 262, 380, 96, "runtime", "View objects (the view hub)", [
      "runtime UI state of each open view",
      "served as A2UI to every connected client",
      "know nothing of any server part",
    ]),
    box(540, 262, 380, 96, "runtime", "Commands", [
      "one API for people, agents, MCP and HTTP",
      "under the caller's access",
      "use only adapters",
    ]),
    arrow(
      [
        [420, 300],
        [540, 300],
      ],
      { label: "actions run", at: [480, 290] },
    ),
    box(40, 388, 880, 64, "adapter", "Adapters: typed, thin, mostly stateless", [
      "the fragment's own, other fragments', the runtime's (Views, Settings, L10n, Access, Projects)",
    ]),
    arrow(
      [
        [230, 358],
        [230, 388],
      ],
      { label: "load, write", at: [236, 378], anchor: "start" },
    ),
    arrow(
      [
        [730, 358],
        [730, 388],
      ],
      { label: "use", at: [736, 378], anchor: "start" },
    ),
    arrow(
      [
        [380, 388],
        [380, 358],
      ],
      {
        dashed: true,
        label: "typed changes",
        at: [386, 378],
        anchor: "start",
      },
    ),
    // server parts
    group(
      20,
      540,
      600,
      176,
      "server",
      "The fragment's server part · a Durable Object or a facet",
      "one per runtime and fragment; persistence and the fragment's own caches",
      { bottom: true },
    ),
    box(330, 556, 270, 92, "server", "Main instance", [
      "SQLite and key-value storage",
      "in-memory caches, alarm",
      "server methods, HTTP `fetch`",
    ]),
    box(40, 556, 270, 92, "server", "Keyed instances", [
      "one Durable Object per key",
      "`<runtime>/<fragment>:<key>`",
      "e.g. one per FSM run",
    ]),
    box(660, 556, 260, 110, "engine", "Workflows", [
      "run by the host's engine",
      "started by the server part",
      "(`ctx.jobs`); steps call back",
      "(`env.server`), resume on restart",
    ]),
    arrow(
      [
        [600, 602],
        [660, 602],
      ],
      { both: true },
    ),
    arrow(
      [
        [400, 452],
        [400, 556],
      ],
      {
        label: ["RPC, with the", "caller's identity"],
        at: [394, 500],
        anchor: "end",
      },
    ),
    arrow(
      [
        [500, 556],
        [500, 452],
      ],
      {
        dashed: true,
        label: ["events", "(`ctx.emit`)"],
        at: [506, 500],
        anchor: "start",
      },
    ),
    arrow(
      [
        [175, 452],
        [175, 556],
      ],
      {
        label: "`f.instance(key)`",
        at: [181, 500],
        anchor: "start",
      },
    ),
  ].join(""),
);

// ---- 2. a fragment, part by part ---------------------------------------------------------------

svg(
  "fragment-parts",
  960,
  470,
  "A fragment, part by part, by where each part runs",
  "One fragment package has parts in four places. In the page: React components for its custom view parts, only when the basic A2UI components are not enough. In the app runtime: view types, commands, adapters, menus, settings and texts. In its server part: server methods, storage, caches, the alarm, HTTP routes, keyed instances and its own Durable Object classes. In the host's engine: its Workflows. Its contract, api.ts, holds the tokens and types that every other part and every other fragment imports.",
  [
    line(40, 44, "Where each part of one fragment runs", { size: 15, weight: 700 }),
    box(40, 66, 180, 250, "client", "Page", [
      "React components",
      "for custom view parts",
      "(`client.ts`)",
      "",
      "Basic A2UI needs none:",
      "column, row, text, field,",
      "list, button…",
    ]),
    box(266, 66, 214, 250, "runtime", "App runtime", [
      "view types: load, draw,",
      "act (`views.ts`)",
      "commands, menus",
      "(`commands.ts`)",
      "adapters (`adapters.ts`)",
      "settings, texts (l10n)",
      "listeners: `f.on`",
      "",
      "the runtime half",
    ]),
    box(526, 66, 200, 250, "server", "Server part", [
      "server methods",
      "(`server.ts`)",
      "SQL tables, key-value",
      "in-memory caches",
      "the alarm, `fetch`",
      "keyed instances",
      "own DO classes",
      "",
      "a DO, or a facet",
    ]),
    box(772, 66, 148, 250, "engine", "Host's engine", [
      "Workflows",
      "(`workflow.ts`)",
      "",
      "declared in",
      "`bindings.workflows`",
    ]),
    arrow(
      [
        [220, 150],
        [266, 150],
      ],
      { both: true },
    ),
    tag(243, 136, "A2UI"),
    arrow([
      [480, 150],
      [526, 150],
    ]),
    tag(503, 136, "RPC"),
    arrow(
      [
        [726, 150],
        [772, 150],
      ],
      { both: true },
    ),
    tag(749, 136, "steps"),
    box(40, 344, 880, 96, "contract", "The contract: `api.ts`", [
      "tokens (typed ids) of its commands, adapters, view types and changes, with their types",
      "the only file other fragments, the page and agents import: they find the parts through the registry",
    ]),
    arrow(
      [
        [130, 344],
        [130, 316],
      ],
      { dashed: true },
    ),
    arrow(
      [
        [373, 344],
        [373, 316],
      ],
      { dashed: true },
    ),
    arrow(
      [
        [626, 344],
        [626, 316],
      ],
      { dashed: true },
    ),
    arrow(
      [
        [846, 344],
        [846, 316],
      ],
      { dashed: true },
    ),
  ].join(""),
);

// ---- 3. one click, end to end ------------------------------------------------------------------

{
  const lanes = [
    { x: 110, kind: "client", title: "Pages, agents" },
    { x: 290, kind: "runtime", title: "View object" },
    { x: 470, kind: "runtime", title: "Command" },
    { x: 650, kind: "adapter", title: "Adapter" },
    { x: 840, kind: "server", title: "Server part" },
  ];
  const top = 30;
  const bottom = 560;
  const parts = lanes.map(
    (l) =>
      box(l.x - 75, top, 150, 40, l.kind, l.title, [], { center: true }) +
      `<line x1="${l.x}" y1="${top + 40}" x2="${l.x}" y2="${bottom}" stroke="#c3c8cf" stroke-width="1.2" stroke-dasharray="4 4"/>`,
  );
  const X = (i) => lanes[i].x;
  const step = (n, y, from, to, label, opts = {}) => {
    const dir = X(to) > X(from) ? 1 : -1;
    return (
      arrow(
        [
          [X(from) + dir * 4, y],
          [X(to) - dir * 4, y],
        ],
        opts,
      ) + tag((X(from) + X(to)) / 2, y - 12, `${n}. ${label}`)
    );
  };
  const self = (n, y, i, label) =>
    arrow([
      [X(i) + 4, y],
      [X(i) + 40, y],
      [X(i) + 40, y + 22],
      [X(i) + 6, y + 22],
    ]) + tag(X(i) - 6, y + 8, `${n}. ${label}`, "end");
  svg(
    "one-click",
    960,
    590,
    "One click, end to end: a view's action through a command, an adapter and the server part, and the change back to every client",
    "1. A page sends a view action as A2UI. 2. The view object's action runs a command. 3. The command calls an adapter. 4. The adapter calls the fragment's server part over RPC with the caller's identity. 5. The server part writes its storage. 6. It answers. 7. The adapter publishes a typed change. 8. Every view type that declared that change reloads its open objects from adapters. 9. The view hub sends each subscribed page and agent the A2UI difference.",
    [
      ...parts,
      step(1, 110, 0, 1, "action (A2UI)"),
      step(2, 160, 1, 2, "`runtime.run(Greet)`"),
      step(3, 210, 2, 3, "`greetings.greet(name)`"),
      step(4, 260, 3, 4, "RPC + caller"),
      self(5, 290, 4, "writes SQLite"),
      step(6, 350, 4, 3, "count", { dashed: true }),
      step(7, 400, 3, 1, "`publish(Greeted)`", { dashed: true }),
      step(8, 450, 1, 3, "load again, from adapters"),
      step(9, 510, 1, 0, "A2UI difference to every subscriber", { dashed: true }),
      line(
        480,
        580 - 6,
        "Steps 7 and 8 are the typed change channel (prototype, statewalker-platform#497).",
        {
          size: 11.5,
          fill: MUTED,
          anchor: "middle",
        },
      ),
    ].join(""),
  );
}

// ---- 4. where a server part runs ---------------------------------------------------------------

svg(
  "placement",
  960,
  470,
  "Where a fragment's server part can run",
  "Three placements of one server part. As its own Durable Object, today's default on every host: one network call from the app runtime. As a facet of the app runtime Durable Object: its own isolate and SQLite on the runtime's machine, cheap calls, but on workerd the same thread. As a facet of a supervisor Durable Object of its own: its own machine and CPU, at the cost of a network call. Keyed instances always stay Durable Objects of their own; a facet cannot set alarms, so its supervisor keeps them.",
  [
    line(40, 44, "Where a server part runs: the same code, three placements", {
      size: 15,
      weight: 700,
    }),
    // a: own DO
    line(40, 80, "A. Its own Durable Object (today)", { size: 13.5, weight: 650 }),
    box(40, 96, 270, 70, "runtime", "App runtime DO", ["`<user>/<app>`"]),
    box(40, 236, 270, 70, "server", "Fragment instance DO", ["`<user>/<app>/<fragment>`"]),
    arrow(
      [
        [175, 166],
        [175, 236],
      ],
      { label: "RPC over the network", at: [181, 206], anchor: "start" },
    ),
    line(40, 336, "Own storage and CPU; one network call.", { size: 12, fill: MUTED }),
    // b: facet of the runtime
    line(350, 80, "B. A facet of the app runtime", { size: 13.5, weight: 650 }),
    `<rect x="350" y="96" width="270" height="210" rx="10" fill="${KINDS.runtime.fill}" stroke="${KINDS.runtime.stroke}" stroke-width="1.5"/>`,
    line(364, 120, "App runtime DO", { size: 14, weight: 650, fill: KINDS.runtime.label }),
    line(364, 140, "supervises the facet", { fill: MUTED }),
    box(372, 200, 226, 86, "server", "Server part (facet)", [
      "own isolate and SQLite",
      "same machine and thread",
    ]),
    arrow(
      [
        [485, 150],
        [485, 200],
      ],
      { label: "~0.3 ms", at: [491, 180], anchor: "start" },
    ),
    line(350, 336, "Isolated and close; shares the runtime's CPU", { size: 12, fill: MUTED }),
    line(350, 354, "on workerd (CellB runs facets in parallel).", { size: 12, fill: MUTED }),
    // c: facet of its own supervisor
    line(660, 80, "C. A facet of its own supervisor", { size: 13.5, weight: 650 }),
    box(660, 96, 260, 70, "runtime", "App runtime DO", ["`<user>/<app>`"]),
    `<rect x="660" y="196" width="260" height="110" rx="10" fill="${KINDS.edge.fill}" stroke="${KINDS.edge.stroke}" stroke-width="1.5"/>`,
    line(674, 218, "Supervisor DO (per fragment)", {
      size: 13,
      weight: 650,
      fill: KINDS.edge.label,
    }),
    box(678, 230, 224, 62, "server", "Server part (facet)", ["own machine and CPU"]),
    arrow(
      [
        [790, 166],
        [790, 196],
      ],
      { label: "network", at: [796, 186], anchor: "start" },
    ),
    line(660, 336, "Own CPU for heavy or untrusted code;", { size: 12, fill: MUTED }),
    line(660, 354, "one network call.", { size: 12, fill: MUTED }),
    // notes
    `<line x1="40" y1="380" x2="920" y2="380" stroke="#e1e4e8"/>`,
    line(
      40,
      406,
      "Keyed instances (one per FSM run, `<runtime>/<fragment>:<key>`) always stay Durable Objects of their own, spread over machines.",
      { size: 12, fill: INK },
    ),
    line(
      40,
      428,
      "A facet sets no alarm: its supervisor keeps it. Loaded code gets storage only as a facet, so a fragment loaded at run time is B or C.",
      { size: 12, fill: INK },
    ),
    line(
      40,
      450,
      "Adapters call the server part the same way in all three: the placement is the host's choice, not the fragment's code.",
      { size: 12, fill: INK },
    ),
  ].join(""),
);

// ---- 5. the home page: what the architecture gives its users ------------------------------------

/** Lucide icons (ISC licence, lucide.dev), as their 24×24 nodes. */
const LUCIDE = {
  /** notebook-pen */
  notes:
    '<path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4"/><path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><path d="M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"/>',
  /** book-open */
  wiki: '<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z"/>',
  /** hammer */
  build:
    '<path d="m15 12-9.373 9.373a1 1 0 0 1-3.001-3L12 9"/><path d="m18 15 4-4"/><path d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172v-.344a2 2 0 0 0-.586-1.414l-1.657-1.657A6 6 0 0 0 12.516 3H9l1.243 1.243A6 6 0 0 1 12 8.485V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5"/>',
  /** list-checks */
  todos:
    '<path d="M13 5h8"/><path d="M13 12h8"/><path d="M13 19h8"/><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/>',
  /** puzzle */
  own: '<path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
};
const icon = (name, x, y, size, color) =>
  `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${LUCIDE[name]}</g>`;
/** A client with its icon on the left. */
const client = (x, y, w, h, name, title, sub) => {
  const k = KINDS.client;
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${k.fill}" stroke="${k.stroke}" stroke-width="1.5"/>` +
    icon(name, x + 16, y + (h - 30) / 2, 30, k.stroke) +
    line(x + 60, y + 24, title, { size: 14, weight: 650, fill: k.label }) +
    line(x + 60, y + 42, sub, { fill: MUTED })
  );
};
// Drawn after Mikhail's sketch (2026-12-20): people over A2UI and agents over MCP reach the app
// runtime's commands and views; the runtime holds the context; each fragment's runtime adapter
// calls its Durable Object over RPC; each Durable Object keeps its own storage.

{
  const COLS = [130, 265, 400, 535, 670];
  const NAMES = ["Notes", "Wiki", "Build", "Todos", "Your own"];
  const ICONS = ["notes", "wiki", "build", "todos", "own"];
  const tab = (x) =>
    `<rect x="${x - 24}" y="111" width="48" height="18" rx="4" fill="url(#hatch)" stroke="${KINDS.runtime.stroke}" stroke-width="1.3"/>`;
  const adapter = (x, label, dashed, ic) =>
    `<rect x="${x - 62}" y="292" width="124" height="44" rx="10" fill="${KINDS.adapter.fill}" stroke="${KINDS.adapter.stroke}" stroke-width="1.4"${dashed ? ' stroke-dasharray="5 4"' : ""}/>` +
    icon(ic, x - 52, 303, 22, KINDS.adapter.stroke) +
    line(x - 22, 311, label, { size: 12.5, weight: 650, fill: KINDS.adapter.label }) +
    line(x - 22, 327, "adapters", { size: 11, fill: MUTED });
  const object = (x, label, dashed) =>
    `<rect x="${x - 56}" y="392" width="112" height="48" rx="10" fill="${KINDS.server.fill}" stroke="${KINDS.server.stroke}" stroke-width="1.5"${dashed ? ' stroke-dasharray="5 4"' : ""}/>` +
    line(x, 413, label, { size: 12.5, weight: 650, fill: KINDS.server.label, anchor: "middle" }) +
    line(x, 430, "Durable Object", { size: 11, fill: MUTED, anchor: "middle" });
  const S = KINDS.server.stroke;
  const cylinder = (x, y) =>
    `<path d="M${x - 14} ${y + 5} v20 a14 5 0 0 0 28 0 v-20" fill="#ffffff" stroke="${S}" stroke-width="1.3"/>` +
    `<ellipse cx="${x}" cy="${y + 5}" rx="14" ry="5" fill="#ffffff" stroke="${S}" stroke-width="1.3"/>`;
  const sheet = (x, y) =>
    `<rect x="${x - 13}" y="${y}" width="26" height="30" rx="2" fill="#ffffff" stroke="${S}" stroke-width="1.3"/>` +
    [8, 14, 20]
      .map((d) => `<line x1="${x - 8}" y1="${y + d}" x2="${x + 8}" y2="${y + d}" stroke="${S}"/>`)
      .join("");
  const flow = (x, y) =>
    `<rect x="${x - 18}" y="${y}" width="11" height="9" fill="#ffffff" stroke="${S}" stroke-width="1.2"/>` +
    `<rect x="${x + 7}" y="${y}" width="11" height="9" fill="#ffffff" stroke="${S}" stroke-width="1.2"/>` +
    `<rect x="${x - 5}" y="${y + 21}" width="11" height="9" fill="#ffffff" stroke="${S}" stroke-width="1.2"/>` +
    `<path d="M${x - 7} ${y + 4} H${x + 7} M${x + 12} ${y + 9} L${x + 3} ${y + 21} M${x - 12} ${y + 9} L${x - 3} ${y + 21}" stroke="${S}" stroke-width="1.2" fill="none"/>`;
  const stores = [
    cylinder(COLS[0], 456),
    sheet(COLS[1], 458),
    flow(COLS[2], 458),
    cylinder(COLS[3] - 18, 456) + sheet(COLS[3] + 18, 458),
    line(COLS[4], 478, "…", { size: 18, weight: 700, fill: S, anchor: "middle" }),
  ];
  /** A plain-text note on the right, centred on `cy`, with a horizontal leader from `fromX`. */
  const note = (cy, title, sub, fromX) =>
    `<line x1="${fromX + 6}" y1="${cy}" x2="770" y2="${cy}" stroke="#9aa3af" stroke-width="1.1" stroke-dasharray="3 3"/>` +
    `<line x1="778" y1="${cy - 20}" x2="778" y2="${cy + 20}" stroke="${KINDS.runtime.stroke}" stroke-width="2"/>` +
    line(790, cy - 5, title, { size: 13, weight: 700, fill: INK }) +
    line(790, cy + 14, sub, { size: 11.5, fill: MUTED });
  /** A faint dotted frame around one fragment's adapters and Durable Object. */
  const fragment = (x) =>
    `<rect x="${x - 66}" y="288" width="132" height="158" rx="12" fill="none" stroke="${KINDS.server.stroke}" stroke-width="1" stroke-dasharray="2 3" opacity="0.6"/>`;
  const host = (x, w, label) =>
    `<rect x="${x}" y="532" width="${w}" height="30" rx="15" fill="${KINDS.edge.fill}" stroke="${KINDS.edge.stroke}" stroke-width="1.3"/>` +
    line(x + w / 2, 552, label, {
      size: 12,
      weight: 600,
      fill: KINDS.edge.label,
      anchor: "middle",
    });
  const bracket = (x, y1, y2, label, color) =>
    `<path d="M${x + 8} ${y1} H${x} V${y2} H${x + 8}" fill="none" stroke="${color}" stroke-width="1.6"/>` +
    `<text x="${x - 8}" y="${(y1 + y2) / 2}" font-size="12" font-weight="700" letter-spacing="1.5" fill="${color}" text-anchor="middle" transform="rotate(-90 ${x - 8} ${(y1 + y2) / 2})">${esc(label)}</text>`;
  svg(
    "benefits",
    960,
    584,
    "What the platform gives: people and AI agents work in one app runtime on one context; each fragment adds a runtime adapter and keeps its data in a Durable Object of its own",
    "People reach the app runtime over A2UI and AI agents over MCP, through the same commands and views. The app runtime holds the workspace, projects and resources, and the context: files, data, settings and members. Each fragment (notes, wiki, build, todos, or your own) adds a runtime adapter, which calls the fragment's own Durable Object over RPC; each Durable Object keeps its own storage: tables, documents, a build's graph. Fragments are added at run time, each one is isolated and scales on its own, and the same code runs in a browser tab, on a server, in a mesh of peers and on Cloudflare.",
    [
      `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${KINDS.runtime.fill}"/><line x1="0" y1="0" x2="0" y2="6" stroke="${KINDS.runtime.stroke}" stroke-width="1.4"/></pattern></defs>`,
      // clients
      client(150, 18, 240, 54, "users", "People", "in a browser tab"),
      client(530, 18, 240, 54, "bot", "AI agents", "assistants, MCP clients"),
      arrow(
        [
          [270, 72],
          [270, 108],
        ],
        { both: true },
      ),
      tag(278, 94, "A2UI", "start"),
      arrow(
        [
          [650, 72],
          [650, 108],
        ],
        { both: true },
      ),
      tag(658, 94, "MCP", "start"),
      // the app runtime
      `<rect x="60" y="120" width="700" height="226" rx="14" fill="${KINDS.runtime.fill}" stroke="${KINDS.runtime.stroke}" stroke-width="1.6"/>`,
      // commands and views use the adapters
      ...COLS.map(
        (x) =>
          `<line x1="${x}" y1="129" x2="${x}" y2="292" stroke="${KINDS.runtime.stroke}" stroke-width="1.1" stroke-dasharray="4 4" opacity="0.7"/>`,
      ),
      ...COLS.map((x) => tab(x)),
      `<rect x="70" y="136" width="196" height="42" rx="6" fill="${KINDS.runtime.fill}"/>`,
      `<rect x="572" y="136" width="180" height="40" rx="6" fill="${KINDS.runtime.fill}"/>`,
      line(76, 152, "App runtime", { size: 14.5, weight: 700, fill: KINDS.runtime.label }),
      line(76, 170, "workspace · projects · resources", { size: 11.5, fill: MUTED }),
      line(744, 152, "commands and views", {
        size: 11.5,
        weight: 600,
        fill: KINDS.runtime.label,
        anchor: "end",
      }),
      line(744, 168, "the same for people and agents", { size: 11, fill: MUTED, anchor: "end" }),
      `<rect x="250" y="184" width="320" height="86" rx="12" fill="#ffffff" stroke="${KINDS.contract.stroke}" stroke-width="1.5"/>`,
      line(410, 214, "Your context", { size: 15, weight: 700, fill: INK, anchor: "middle" }),
      line(410, 236, "files · data · settings · members", {
        size: 12,
        fill: MUTED,
        anchor: "middle",
      }),
      line(410, 254, "shared by every fragment", { size: 11.5, fill: MUTED, anchor: "middle" }),
      ...COLS.map((x, i) => adapter(x, NAMES[i], i === 4, ICONS[i])),
      `<rect x="232" y="271" width="356" height="15" rx="4" fill="${KINDS.runtime.fill}"/>`,
      line(410, 282, "run-time adapters, provided by each fragment", {
        size: 11.5,
        weight: 600,
        fill: KINDS.adapter.label,
        anchor: "middle",
      }),
      ...COLS.map((x) => fragment(x)),
      // RPC
      `<line x1="72" y1="368" x2="748" y2="368" stroke="#9aa3af" stroke-dasharray="2 4"/>`,
      tag(76, 372, "RPC", "start"),
      ...COLS.map((x) =>
        arrow([
          [x, 332],
          [x, 392],
        ]),
      ),
      ...COLS.map((x, i) => object(x, NAMES[i], i === 4)),
      ...COLS.map(
        (x) => `<line x1="${x}" y1="440" x2="${x}" y2="456" stroke="${S}" stroke-width="1.2"/>`,
      ),
      ...stores,
      line(410, 506, "each fragment: run-time adapters and a Durable Object with its own storage", {
        size: 11.5,
        fill: MUTED,
        anchor: "middle",
      }),
      // hosts
      host(70, 130, "Browser tab"),
      host(212, 200, "Server (Node, Bun, workerd)"),
      host(424, 136, "Mesh of peers"),
      host(572, 130, "Cloudflare"),
      // the two layers, as in the sketch
      bracket(36, 120, 346, "APP RUNTIME", KINDS.runtime.stroke),
      bracket(48, 286, 500, "FRAGMENTS", KINDS.server.stroke),
      // benefits
      note(45, "People and AI", "one command, one access", 770),
      note(227, "Context stays", "features come to it", 570),
      note(314, "Added at run time", "no export, no rebuild", 732),
      note(416, "Isolation, scale", "own storage, own object", 726),
      note(547, "Isomorphic", "one code, every host", 702),
    ].join(""),
  );
}

console.log(`diagrams written to ${out}`);
