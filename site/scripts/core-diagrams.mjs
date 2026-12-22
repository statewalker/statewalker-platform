// The diagrams of the core packages' READMEs (packages/*/README.md, "Architecture"): how the parts
// relate, drawn like the site's first page (diagrams.mjs `benefits`): clients on top, the app
// runtime in the middle, each fragment's Durable Object under it. Same colours and glyphs as the
// guide's (docs/guide/legend.md).
//
//   node site/scripts/core-diagrams.mjs    writes docs/diagrams/core/*.svg

import { fileURLToPath } from "node:url";
import {
  arrow,
  badge,
  esc,
  glyph,
  group,
  INK,
  KINDS,
  line,
  MUTED,
  note,
  part,
  tag,
  writeSvg,
} from "./diagram-kit.mjs";

const OUT = fileURLToPath(new URL("../../docs/diagrams/core", import.meta.url));

/** A filled frame: the app runtime, or the page. */
const frame = (x, y, w, h, kind, title, sub) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${KINDS[kind].fill}" stroke="${KINDS[kind].stroke}" stroke-width="1.6"/>` +
  line(x + 16, y + 24, title, { size: 14.5, weight: 700, fill: KINDS[kind].label }) +
  (sub ? line(x + 16, y + 42, sub, { size: 11.5, fill: MUTED }) : "");

/** A remark at the right edge, as on the first page: a bar, a title and a line. */
const remark = (y, title, sub, x = 778) =>
  `<rect x="${x}" y="${y - 18}" width="2" height="38" fill="${KINDS.runtime.stroke}"/>` +
  line(x + 12, y - 3, title, { size: 12.5, weight: 700, fill: INK }) +
  line(x + 12, y + 15, sub, { size: 11.5, fill: MUTED });

/** A Durable Object with its storage drawn beside its text. */
const object = (x, y, w, title, lines, h = 78) =>
  part(x, y, w, h, "server", title, lines) + glyph("storage", x + w - 26, y + h - 26, 18);

/** A small adapter: its name and the fragment that provides it. */
const adapter = (x, y, w, name, from) => part(x, y, w, 52, "adapter", name, [from]);

// ---- core.sdk: all the parts ------------------------------------------------------------------

writeSvg(
  OUT,
  "parts",
  960,
  736,
  "The parts of an application and how they relate",
  "At the top, a page that draws A2UI with UI components, AI agents and programs. They reach the app runtime, one Durable Object per user and application, through the edge, which checks who calls. In the runtime, view objects and commands use adapters. Adapters are attached to the levels of the workspace: the workspace itself, its projects and mounts, and its resources. Fragments contribute the views, the commands and the adapters. Below, each fragment has a server part, a Durable Object with its own storage, which only its own adapters call, over RPC.",
  [
    part(40, 18, 330, 62, "client", "Page", ["draws A2UI with UI components"]),
    part(390, 18, 170, 62, "client", "AI agent", ["MCP, tools"]),
    part(580, 18, 170, 62, "client", "Program", ["HTTP API"]),
    `<rect x="40" y="110" width="710" height="34" rx="9" fill="${KINDS.edge.fill}" stroke="${KINDS.edge.stroke}" stroke-width="1.5"/>`,
    line(395, 132, "Edge: the one entry, checks the caller's token", {
      size: 12.5,
      weight: 650,
      fill: KINDS.edge.label,
      anchor: "middle",
    }),
    arrow(
      [
        [205, 80],
        [205, 110],
      ],
      { both: true },
    ),
    arrow([
      [475, 80],
      [475, 110],
    ]),
    arrow([
      [665, 80],
      [665, 110],
    ]),
    frame(
      20,
      172,
      740,
      368,
      "runtime",
      "App runtime",
      "one Durable Object per user and application",
    ),
    arrow(
      [
        [320, 144],
        [320, 226],
      ],
      { kind: "a2ui" },
    ),
    tag(329, 163, "A2UI", "start"),
    arrow(
      [
        [575, 144],
        [575, 226],
      ],
      { kind: "http" },
    ),
    tag(584, 163, "commands", "start"),
    part(40, 226, 330, 80, "view", "View objects", [
      "the state of each open view,",
      "shared by every page that shows it",
    ]),
    part(430, 226, 310, 80, "command", "Commands", [
      "one action for people, agents,",
      "programs and other commands",
    ]),
    arrow(
      [
        [370, 266],
        [430, 266],
      ],
      { kind: "call" },
    ),
    tag(400, 258, "run"),
    arrow(
      [
        [205, 306],
        [205, 350],
      ],
      { kind: "call" },
    ),
    tag(214, 332, "read, write", "start"),
    arrow(
      [
        [585, 306],
        [585, 350],
      ],
      { kind: "call" },
    ),
    tag(594, 332, "use", "start"),
    group(
      40,
      350,
      700,
      174,
      "registry",
      "Workspace, projects and resources",
      "each level carries the adapters that fragments attach to it",
    ),
    part(56, 402, 156, 108, "contract", "Workspace", [], { glyph: false }),
    part(226, 402, 156, 108, "contract", "Project", [], { glyph: false }),
    part(396, 402, 156, 108, "contract", "Mount", [], { glyph: false }),
    part(566, 402, 158, 108, "contract", "Resource", [], { glyph: false }),
    ...[56, 226, 396, 566].map((x) => adapter(x + 10, 446, 136, "Adapters", "of fragments")),
    object(60, 600, 200, "Notes", ["its server part,", "a Durable Object"]),
    object(290, 600, 200, "Files", ["its server part,", "a Durable Object"]),
    part(520, 600, 220, 78, "server", "Your fragment", ["its server part,", "a Durable Object"], {
      dashed: true,
    }),
    ...[160, 390, 630].map((x) =>
      arrow(
        [
          [x, 524],
          [x, 600],
        ],
        { kind: "rpc" },
      ),
    ),
    tag(170, 574, "RPC", "start"),
    tag(400, 574, "RPC", "start"),
    tag(640, 574, "RPC", "start"),
    line(
      400,
      710,
      "a fragment = views, commands and adapters in the runtime + a server part of its own",
      {
        size: 12,
        fill: MUTED,
        anchor: "middle",
      },
    ),
    remark(48, "Clients", "see and do the same"),
    remark(204, "App runtime", "loads the fragments"),
    remark(264, "Views, commands", "use adapters only"),
    remark(400, "Your context", "files, data, settings"),
    remark(478, "Adapters", "call each other directly"),
    remark(568, "RPC", "only to their own object"),
    remark(638, "Server parts", "own data, own object"),
  ].join(""),
);

// ---- core.sdk: adapters on the workspace ------------------------------------------------------

writeSvg(
  OUT,
  "adapters",
  960,
  560,
  "Fragments attach adapters to the workspace, its projects, mounts and resources",
  "The workspace holds projects and mounts, and a mount holds resources. Fragments attach adapters to each level. Settings, the runtime's own, is on the workspace. A project can carry an adapter of your fragment. RecentNotes, from the markdown fragment, is on the workspace and calls the markdown fragment's Durable Object over RPC. ProjectFiles, from the files fragment, is on the mount and calls that fragment's Durable Object over RPC. On a resource, the markdown fragment's Outline calls FileContent, from the files fragment, directly, and FileContent calls ProjectFiles directly. A lookup that finds no adapter on a level goes on to the level above.",
  [
    group(20, 20, 660, 120, "registry", "Workspace", "`workspace://alice/notes`"),
    adapter(250, 70, 180, "Settings", "the runtime"),
    adapter(480, 70, 180, "RecentNotes", "markdown"),
    group(20, 190, 290, 130, "registry", "Project", "`project://site`"),
    part(110, 250, 180, 52, "adapter", "Your adapter", ["your fragment"], { dashed: true }),
    group(340, 190, 340, 130, "registry", "Mount", "`mount://notes`"),
    adapter(480, 250, 180, "ProjectFiles", "system.files"),
    group(20, 380, 660, 130, "registry", "Resource", "`resource://notes/plan.md`"),
    adapter(110, 440, 180, "Outline", "markdown"),
    adapter(480, 440, 180, "FileContent", "system.files"),
    // the tree: a lookup goes on to the level above
    arrow(
      [
        [60, 190],
        [60, 140],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [390, 190],
        [390, 140],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [390, 380],
        [390, 320],
      ],
      { kind: "lookup" },
    ),
    // direct calls
    arrow(
      [
        [290, 466],
        [480, 466],
      ],
      { kind: "call" },
    ),
    tag(385, 456, "direct call"),
    arrow(
      [
        [570, 440],
        [570, 302],
      ],
      { kind: "call" },
    ),
    tag(580, 356, "direct call", "start"),
    // their own objects
    object(760, 62, 180, "markdown", ["its Durable Object"], 70),
    object(760, 241, 180, "system.files", ["its Durable Object"], 70),
    arrow(
      [
        [660, 96],
        [760, 96],
      ],
      { kind: "rpc" },
    ),
    tag(718, 86, "RPC"),
    arrow(
      [
        [660, 276],
        [760, 276],
      ],
      { kind: "rpc" },
    ),
    tag(718, 266, "RPC"),
    note(700, 420, ["`Outline` has no server part to call:", "it computes from the file's text."]),
    line(350, 536, "dotted: a level without the adapter asks the level above", {
      size: 12,
      fill: MUTED,
      anchor: "middle",
    }),
  ].join(""),
);

// ---- core.sdk, core.shell.browser, core.ui.view-shadcn: one interaction -----------------------

writeSvg(
  OUT,
  "views",
  960,
  700,
  "From a click to the server part and back: view objects, commands, A2UI and UI components",
  "The page draws a view from standard A2UI components, which come from webrun-views-react, and from the fragment's own React components, which use the UI components of core.ui.view-shadcn, as the shell does. 1: a click is sent to the view object as an action over A2UI. 2: the view object runs a command. 3: the command calls an adapter. 4: the adapter calls its fragment's server part over RPC. 5: the server part announces the change, and the runtime passes it to the open views. 6: the view object loads its data again through adapters. 7: every page that shows the view gets the difference over A2UI.",
  [
    frame(20, 18, 740, 192, "client", "Page", "core.shell.browser"),
    part(
      40,
      72,
      210,
      120,
      "view",
      "Standard components",
      ["Text, Button, List, …", "from webrun-views-react,", "in the same theme"],
      { glyph: false },
    ),
    part(270, 72, 220, 62, "client", "Menus, panels, dialogs", ["the shell"], { glyph: false }),
    part(510, 72, 230, 62, "view", "Fragment's components", ["React, from its `client.ts`"], {
      glyph: false,
    }),
    `<rect x="270" y="152" width="470" height="40" rx="9" fill="#ffffff" stroke="${KINDS.client.stroke}" stroke-width="1.5"/>`,
    line(505, 177, "UI components (core.ui.view-shadcn)", {
      size: 12.5,
      weight: 650,
      fill: KINDS.client.label,
      anchor: "middle",
    }),
    ...[380, 625].map((x) =>
      arrow([
        [x, 134],
        [x, 152],
      ]),
    ),
    frame(20, 270, 740, 268, "runtime", "App runtime", "core.host"),
    arrow(
      [
        [150, 210],
        [150, 324],
      ],
      { kind: "a2ui", both: false },
    ),
    badge(1, 150, 240, "a2ui"),
    tag(164, 244, "action", "start"),
    arrow(
      [
        [270, 324],
        [270, 210],
      ],
      { kind: "a2ui", both: false },
    ),
    badge(7, 270, 240, "a2ui"),
    tag(284, 244, "what changed", "start"),
    part(40, 324, 330, 96, "view", "View object", [
      "data it loads, fields people type in,",
      "components as A2UI,",
      "actions",
    ]),
    part(480, 324, 260, 96, "command", "Command", [
      "checks the input and",
      "what the caller may do",
    ]),
    arrow(
      [
        [370, 372],
        [480, 372],
      ],
      { kind: "call" },
    ),
    badge(2, 425, 372),
    part(190, 470, 550, 52, "adapter", "Adapters", ["typed objects, found by token"]),
    arrow(
      [
        [610, 420],
        [610, 470],
      ],
      { kind: "call" },
    ),
    badge(3, 610, 443),
    arrow(
      [
        [250, 640],
        [110, 640],
        [110, 420],
      ],
      { kind: "emit" },
    ),
    badge(5, 110, 580, "emit"),
    tag(124, 584, "change", "start"),
    arrow(
      [
        [290, 420],
        [290, 470],
      ],
      { kind: "call" },
    ),
    badge(6, 290, 443),
    tag(304, 447, "load", "start"),
    object(250, 600, 280, "Server part", [
      "the fragment's Durable Object,",
      "with its own storage",
    ]),
    arrow(
      [
        [390, 522],
        [390, 600],
      ],
      { kind: "rpc" },
    ),
    badge(4, 390, 560, "rpc"),
    tag(404, 564, "RPC", "start"),
    remark(100, "Draws", "holds no state"),
    remark(240, "A2UI", "views as data"),
    remark(370, "Runtime UI state", "one view, many pages"),
    remark(496, "Adapters", "the only way to data"),
    remark(640, "Persistent data", "kept per fragment"),
  ].join(""),
);

// ---- core.host: the cells ---------------------------------------------------------------------

writeSvg(
  OUT,
  "cells",
  960,
  620,
  "The cells of core.host: one runtime, its fragments' instances, the user's profile",
  "Clients call the edge, which checks the token. It calls the RuntimeCell, one per user and application. Inside are access checks, commands, the view hub, the registry with the workspace, and the index of jobs. The RuntimeCell calls FragmentCells over RPC: one per fragment, and one per key where a fragment asks for it. It reads and writes the user's ProfileCell, and an optional ArchiveStoreCell with fragments to install. A fragment's instance answers with events and questions to its own runtime only.",
  [
    part(200, 18, 380, 44, "client", "Pages, agents, MCP clients, programs", [], {
      center: true,
      glyph: false,
    }),
    arrow(
      [
        [390, 62],
        [390, 90],
      ],
      { both: true },
    ),
    part(200, 90, 380, 60, "edge", "edge", [
      "`core.host/edge`: checks the token, finds the runtime",
    ]),
    arrow(
      [
        [390, 150],
        [390, 184],
      ],
      { both: true },
    ),
    frame(20, 184, 740, 218, "runtime", "RuntimeCell", "one per user and application"),
    part(40, 240, 160, 62, "runtime", "Access", ["who may do what"]),
    part(220, 240, 160, 62, "command", "Commands", ["check, run, check"]),
    part(400, 240, 160, 62, "view", "View hub", ["open views, A2UI"]),
    part(580, 240, 160, 62, "workflow", "Jobs", ["an index of runs"]),
    part(40, 322, 700, 62, "registry", "Registry and workspace", [
      "what the fragments contribute: adapters, commands, views, settings",
    ]),
    ...[300, 480].map((x) =>
      arrow([
        [x, 302],
        [x, 322],
      ]),
    ),
    part(20, 470, 170, 82, "server", "FragmentCell", ["one per fragment", "and runtime"]),
    part(220, 470, 166, 82, "keyed", "FragmentCell", ["one per key: a run,", "a document"]),
    part(420, 470, 150, 82, "runtime", "ProfileCell", ["one per user:", "settings, vault"]),
    part(600, 470, 160, 82, "archive", "ArchiveStoreCell", ["optional: fragments", "to install"], {
      dashed: true,
    }),
    arrow(
      [
        [80, 402],
        [80, 470],
      ],
      { kind: "rpc" },
    ),
    tag(88, 440, "RPC", "start"),
    arrow(
      [
        [150, 470],
        [150, 402],
      ],
      { kind: "emit" },
    ),
    tag(158, 440, "events", "start"),
    arrow(
      [
        [300, 402],
        [300, 464],
      ],
      { kind: "rpc" },
    ),
    arrow([
      [495, 402],
      [495, 470],
    ]),
    arrow([
      [680, 402],
      [680, 470],
    ]),
    line(390, 592, "each cell is a Durable Object with its own SQLite storage; the host runs it", {
      size: 12,
      fill: MUTED,
      anchor: "middle",
    }),
    remark(120, "One entry", "HTTP, MCP, WebSocket"),
    remark(272, "Every call", "through the same checks"),
    remark(354, "Rebuilt on wake", "from the catalog"),
    remark(512, "Own storage", "per cell"),
  ].join(""),
);

// ---- the hosts --------------------------------------------------------------------------------

const HOST_COLS = [
  [
    "Node",
    "core.host.node",
    ["CellB in this process"],
    ["SQLite in memory,", "or a file per object"],
    "client",
  ],
  [
    "workerd",
    "core.host.workerd",
    ["`workerd serve`,", "or CellB"],
    ["SQLite files", "in a directory"],
    "client",
  ],
  [
    "Browser tab",
    "core.host.browser",
    ["CellB in the page's", "Web Worker"],
    ["SQLite and files", "in the browser (OPFS)"],
    "client",
  ],
  [
    "Cloudflare",
    "core.host.workerd",
    ["a Worker, and one", "for each fragment"],
    ["Durable Objects'", "storage"],
    "client",
  ],
];

writeSvg(
  OUT,
  "hosts",
  960,
  470,
  "One application on every host",
  "An application's catalog of fragments and the cells of core.host make one body of code. Four hosts run it: Node, with core.host.node, on CellB in this process, storing in memory or in files; workerd, with core.host.workerd, storing in a directory; a browser tab, with core.host.browser, on CellB in the page's Web Worker, storing in the browser's private storage; and Cloudflare, with core.host.workerd, as one Worker for the runtime and one for each fragment, storing in Durable Objects.",
  [
    frame(20, 18, 920, 112, "runtime", "The same code everywhere"),
    part(40, 56, 270, 58, "registry", "Your catalog", ["applications and fragments"]),
    part(345, 56, 270, 58, "runtime", "core.host", ["the runtime's cells, the edge"]),
    part(650, 56, 270, 58, "server", "Server parts", ["one object per fragment"]),
    ...HOST_COLS.flatMap(([name, pkg, runs, stores], i) => {
      const x = 20 + i * 235;
      return [
        arrow([
          [x + 107, 130],
          [x + 107, 176],
        ]),
        group(x, 176, 215, 256, "edge", name, `\`${pkg}\``),
        part(x + 14, 238, 187, 82, "runtime", "Runs it", runs),
        part(x + 14, 336, 187, 82, "storage", "Keeps its data", stores),
      ];
    }),
    line(480, 454, "a scenario that passes on one host must pass on the others", {
      size: 12,
      fill: MUTED,
      anchor: "middle",
    }),
  ].join(""),
);

// ---- core.shell.browser: the page -------------------------------------------------------------

writeSvg(
  OUT,
  "page",
  960,
  560,
  "The parts of the page and what each talks to",
  "startPage starts the shell, written in React. The shell draws panels, menus and dialogs, standard A2UI components and the fragments' own components from the page registry. The standard ones come from webrun-views-react; the rest use the UI components of core.ui.view-shadcn, in the same theme. Under it, without React, the vault keeps the user's key in the page, and the connection talks to the app runtime: commands and files over HTTP, views over a WebSocket. The runtime is on a server or in a Web Worker of this page.",
  [
    frame(20, 18, 740, 382, "client", "Page", "`startPage(options)`"),
    group(40, 76, 700, 178, "client", "Shell", "React"),
    part(56, 130, 206, 62, "client", "Panels, menus, dialogs", ["DockView, or a stack"], {
      glyph: false,
    }),
    part(278, 130, 220, 62, "view", "Page registry", ["draws each A2UI component"], {
      glyph: false,
    }),
    part(514, 130, 210, 62, "other", "Fragments' components", ["their `client.ts`"]),
    arrow([
      [514, 161],
      [498, 161],
    ]),
    `<rect x="56" y="206" width="668" height="34" rx="9" fill="#ffffff" stroke="${KINDS.client.stroke}" stroke-width="1.5"/>`,
    line(390, 228, "UI components: core.ui.view-shadcn and webrun-views-react, one theme", {
      size: 12.5,
      weight: 650,
      fill: KINDS.client.label,
      anchor: "middle",
    }),
    part(40, 302, 330, 78, "runtime", "Vault", [
      "`./vault`: seals and opens secrets;",
      "the key stays in the page",
    ]),
    part(
      410,
      302,
      330,
      78,
      "edge",
      "Connection",
      ["`./connection`: runs commands,", "reads files, receives views"],
      { glyph: false },
    ),
    arrow(
      [
        [205, 254],
        [205, 302],
      ],
      { kind: "call" },
    ),
    arrow(
      [
        [575, 254],
        [575, 302],
      ],
      { kind: "call" },
    ),
    arrow(
      [
        [410, 341],
        [370, 341],
      ],
      { kind: "call" },
    ),
    arrow(
      [
        [500, 380],
        [500, 462],
      ],
      { kind: "http" },
    ),
    tag(490, 432, "HTTP: commands, files", "end"),
    arrow(
      [
        [650, 380],
        [650, 462],
      ],
      { kind: "a2ui" },
    ),
    tag(660, 432, "A2UI", "start"),
    part(20, 462, 740, 66, "runtime", "App runtime", [
      "on a server, or in a Web Worker of this page (core.host.browser)",
    ]),
    remark(110, "Shell", "draws what it is sent"),
    remark(222, "One look", "for every fragment"),
    remark(341, "No React here", "usable outside a page"),
    remark(495, "All state", "is in the runtime"),
  ].join(""),
);

// ---- devkit.app.node: building and running ----------------------------------------------------

writeSvg(
  OUT,
  "devkit",
  960,
  500,
  "From an application's files to every host",
  "appBuilder reads an application's catalog, its host entries and its page. It writes a Worker for workerd and CellB, the Cloudflare Workers, and the page with the Worker for a browser tab. runOnHost starts a host on them and runs one scenario; serve shows the page to a person. The hosts are node, workerd, cellb, bun, browser and cloudflare; node runs the catalog directly.",
  [
    group(20, 18, 740, 96, "contract", "Your application"),
    part(40, 52, 210, 50, "registry", "catalog.ts", [], { glyph: true }),
    part(285, 52, 210, 50, "server", "src/hosts/entry-*.ts", [], { glyph: false }),
    part(530, 52, 210, 50, "client", "web/", [], { glyph: true }),
    arrow([
      [390, 114],
      [390, 146],
    ]),
    part(
      20,
      146,
      740,
      48,
      "runtime",
      "appBuilder: one bundle for each host, as the fragments need",
      [],
      { center: true, glyph: false },
    ),
    part(20, 240, 226, 80, "server", "workerd/", ["one Worker"], { glyph: false }),
    part(
      277,
      240,
      226,
      80,
      "server",
      "cloudflare/",
      ["the runtime's Worker,", "and one for each fragment"],
      { glyph: false },
    ),
    part(534, 240, 226, 80, "client", "web/build/", ["the page, and the", "Worker for a tab"], {
      glyph: false,
    }),
    ...[133, 390, 647].map((x) =>
      arrow([
        [x, 194],
        [x, 240],
      ]),
    ),
    ...[133, 390, 647].map((x) =>
      arrow([
        [x, 320],
        [x, 366],
      ]),
    ),
    part(
      20,
      366,
      740,
      48,
      "command",
      "runOnHost: starts a host, runs one scenario on it, stops it",
      [],
      { center: true, glyph: false },
    ),
    ...["node", "workerd", "cellb", "bun", "cloudflare", "browser"].map((name, i) => {
      const x = 20 + i * 125;
      return (
        `<rect x="${x}" y="446" width="115" height="30" rx="15" fill="${KINDS.edge.fill}" stroke="${KINDS.edge.stroke}" stroke-width="1.3"/>` +
        `<text x="${x + 57}" y="466" font-size="12.5" font-weight="650" fill="${KINDS.edge.label}" text-anchor="middle">${esc(name)}</text>` +
        arrow([
          [x + 57, 414],
          [x + 57, 446],
        ])
      );
    }),
    remark(66, "You write", "a list and entries"),
    remark(170, "Build", "nothing per fragment"),
    remark(280, "Output", "one folder per kind"),
    remark(390, "Test", "one scenario, all hosts"),
  ].join(""),
);

console.log(`diagrams written to ${OUT}`);
