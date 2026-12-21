// The fragment guide's diagrams for page 03, adapters (docs/guide/03-adapters.md):
// - 03-adapters.svg: the app runtime's adapters column zoomed (a gateway, a composing adapter, a
//   provider, other fragments' adapters), `ctx.get(Token)` acting as the caller, the RPC out to the
//   server part and the change back to the views;
// - 03-workspace-tree.svg: the registry band zoomed into the workspace tree (workspace, mounts,
//   projects, resources as handles), the providers at each level, and how `get` walks up;
// - 03-resource-views.svg: a resource view opened through its providers, as numbered steps;
// - 03-extension-points.svg: one token, many providers (builders, natures, note actions), read
//   with `registry.match`.
// Every one keeps the overview's lanes and places (l0-l1.mjs, PLACES) and dims what is outside
// its focus.

import {
  arrow,
  badge,
  group,
  inner,
  lanes,
  note,
  part,
  runtimeCols,
  tag,
  writeSvg,
} from "../diagram-kit.mjs";
import { PLACES } from "./l0-l1.mjs";
import { OUT } from "./out.mjs";

const W = 1280;
const { views, commands, adapters } = runtimeCols();
const C = inner("clients");
const E = inner("edge");
const R = inner("runtime");
const S = inner("server");
const H = inner("host");

/** The lanes outside the runtime and the server parts, as the overview has them, dimmed. */
function backdrop({ server = true } = {}) {
  const dim = { dim: true };
  const out = [
    part(C.x, PLACES.clients[0], C.w, 80, "client", "Page", ["draws A2UI"], dim),
    part(C.x, PLACES.clients[1], C.w, 80, "client", "AI agent · MCP", ["commands as tools"], dim),
    part(C.x, PLACES.clients[2], C.w, 80, "client", "Program", ["JSON API, HTTP"], dim),
    part(E.x, PLACES.top, E.w, 300, "edge", "Edge", ["checks the", "caller's", "token"], dim),
    arrow(
      [
        [C.right, 140],
        [E.x, 140],
      ],
      { kind: "a2ui", dim: true },
    ),
    arrow(
      [
        [C.right, 250],
        [E.x, 250],
      ],
      { kind: "http", dim: true },
    ),
    arrow(
      [
        [C.right, 360],
        [E.x, 360],
      ],
      { kind: "http", dim: true },
    ),
    part(H.x, PLACES.top, H.w, 110, "workflow", "Workflows", ["run by the host's", "engine"], dim),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["fragments on offer"], dim),
    part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", ["fragments' code"], dim),
  ];
  if (server)
    out.push(
      part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Storage", ["its own"], dim),
      part(
        S.x + 20,
        PLACES.keyed,
        S.w - 26,
        72,
        "keyed",
        "Keyed instances",
        ["one DO per key"],
        dim,
      ),
    );
  return out.join("");
}

// ---- 03-adapters: the adapters column zoomed ----------------------------------------------------

{
  const h = 680;
  const G = { y: 100, h: 104 }; // the gateway
  const K = { y: 216, h: 104 }; // a composing adapter
  const P = { y: 332, h: 104 }; // a provider on a handle
  const O = { y: 448, h: 58 }; // other fragments' adapters
  const reg = 548;
  const content = [
    lanes(h, {
      focus: ["runtime", "server"],
      subtitles: {
        runtime: "the adapters column, zoomed",
        server: "the gateway's other end",
      },
    }),
    backdrop(),
    // views and commands: the adapters' users
    part(views.x, PLACES.top, views.w, 190, "view", "View type", [
      "`load(object, ctx)`",
      "acts as the runtime",
      "its actions: as the",
      "connection's caller",
      "`on: [Changed]`",
      "reloads it",
    ]),
    part(commands.x, PLACES.top, commands.w, 76, "command", "Handler", [
      "`command(Greet,`",
      "`  (ctx, args) => …)`",
    ]),
    part(commands.x, 188, commands.w, O.y + O.h - 188, "command", "`ctx.get(Token)`", [
      "the adapter for the",
      "call's caller: the",
      "kernel creates a",
      "gateway per caller",
      "(`getFor`); other",
      "adapters are the",
      "same for everyone",
      "",
      "none on this handle:",
      "the parent's, up to",
      "the workspace",
    ]),
    arrow(
      [
        [commands.cx, 176],
        [commands.cx, 188],
      ],
      { kind: "call" },
    ),
    // the adapters
    part(adapters.x, G.y, adapters.w, G.h, "adapter", "Gateway", [
      "`adapter(Greeter,`",
      "`  forward(…))`",
      "as the caller;",
      "frozen, no `then`",
    ]),
    part(adapters.x, K.y, adapters.w, K.h, "adapter", "Composing", [
      "`adapter(T, (f) =>`",
      "`  impl)`",
      "`f.server`, other",
      "adapters, settings",
    ]),
    part(adapters.x, P.y, adapters.w, P.h, "adapter", "Provider", [
      "`provide(Token, {`",
      "`  level, mime,`",
      "`  create })`",
      "on a handle",
    ]),
    part(adapters.x, O.y, adapters.w, O.h, "other", "Other fragments", ["`FileContent`, `L10n`"]),
    ...[G.y + 96, K.y + 52, P.y + 52, O.y + 29].map((y) =>
      arrow(
        [
          [commands.right, y],
          [adapters.x, y],
        ],
        { kind: "lookup" },
      ),
    ),
    // a view's load reaches the gateway as the runtime, over the top
    arrow(
      [
        [360, 100],
        [360, 74],
        [780, 74],
        [780, 100],
      ],
      { kind: "lookup", label: "as the runtime", at: [600, 74] },
    ),
    // the change, back to the views that declare it
    arrow(
      [
        [700, 100],
        [700, 90],
        [430, 90],
        [430, 100],
      ],
      { kind: "emit", label: "change", at: [480, 90] },
    ),
    // the registry
    part(R.x, reg, R.w, 64, "registry", "Registry · the workspace tree", [
      "providers by token: level, then MIME or extension, then priority",
      "`registry.match(handle, id)`, best first; a gateway is made per caller",
    ]),
    arrow(
      [
        [commands.cx, O.y + O.h],
        [commands.cx, reg],
      ],
      { kind: "lookup" },
    ),
    // the server part
    part(S.x, PLACES.top, S.w, 110, "server", "`defineServer(methods)`", [
      "`satisfies`",
      "`ServerOf<GreeterApi>`",
      "each method: `ctx` first",
    ]),
    arrow(
      [
        [R.right, 140],
        [S.x, 140],
      ],
      { kind: "rpc" },
    ),
    tag(838, 126, "RPC"),
    arrow(
      [
        [S.x, 180],
        [R.right, 180],
      ],
      { kind: "emit" },
    ),
    arrow(
      [
        [R.right, K.y + 52],
        [838, K.y + 52],
        [838, 200],
        [S.x, 200],
      ],
      { kind: "rpc" },
    ),
    note(S.x, 412, [
      "Each call carries the envelope:",
      "the caller, the app runtime.",
      "`f.asRuntime().server` acts as",
      "the runtime: an explicit choice.",
    ]),
    note(C.x, h - 34, [
      "Level 2, the adapters column. Views and commands reach state only through adapters, found by token; a gateway forwards to its server part over RPC as the caller; its typed change goes back to the views that declare it.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "03-adapters",
    W,
    h,
    "Level 2: the app runtime's adapters column, zoomed",
    "The lanes of the overview, with the clients, the edge and the host services dimmed. In the app runtime, a view type's load reaches the fragment's gateway as the runtime, and its actions act as the connection's caller. A command's handler asks ctx.get(Token): the kernel creates the fragment's gateway for the call's caller, gives every caller the same instance of other adapters, and walks up to the parent handle, up to the workspace, when the handle has none. The adapters column holds four kinds: the gateway, adapter(Greeter, forward(...)), frozen, answering no then, acting as the caller; a composing adapter, adapter(Token, (f) => impl), which may use f.server, other adapters and settings; a provider on a handle, provide(Token, { level, mime, create }); and other fragments' adapters such as FileContent and L10n. Under them the registry matches providers by token, level, MIME type or extension, and priority. The gateway and the composing adapter call the server part over RPC as the caller; the server part, defineServer(methods) satisfying ServerOf<GreeterApi>, announces a typed change, which goes back to the views that declare it.",
    content,
  );
}

// ---- 03-workspace-tree: the registry band zoomed into handles ---------------------------------

{
  const h = 860;
  const dim = { dim: true };
  const ws = { y: 375, h: 125 };
  const row2 = { y: 520, h: 115 };
  const row3 = { y: 655, h: 110 };
  const half = (R.w - 10) / 2;
  const chips = (y, items) => {
    const w = (R.w - 20 - 30) / 4;
    return items
      .map(([title, line], i) =>
        part(R.x + 10 + i * (w + 10), y, w, 56, "adapter", title, [line], { glyph: false }),
      )
      .join("");
  };
  const content = [
    lanes(h, {
      focus: ["runtime", "server"],
      subtitles: { runtime: "the registry band, zoomed", server: "the providers' server parts" },
    }),
    backdrop({ server: false }),
    // the overview's columns, dimmed
    part(views.x, PLACES.top, views.w, 190, "view", "View hub", ["view objects"], dim),
    part(
      commands.x,
      PLACES.top,
      commands.w,
      190,
      "command",
      "Commands",
      ["use only adapters"],
      dim,
    ),
    part(adapters.x, PLACES.top, adapters.w, 190, "adapter", "Adapters", ["by token"], dim),
    arrow(
      [
        [commands.cx, 290],
        [commands.cx, 318],
      ],
      { kind: "lookup", label: "`ctx.get(Token)`", at: [commands.cx, 310] },
    ),
    // the tree
    group(
      R.x - 5,
      320,
      R.w + 10,
      row3.y + row3.h + 15 - 320,
      "registry",
      "Registry · the workspace tree",
      "`handle.get(Token)`: this level's best provider, else the parent's",
    ),
    group(
      R.x,
      ws.y,
      R.w,
      ws.h,
      "registry",
      "Workspace `workspace://alice/notes`",
      "level workspace",
    ),
    chips(ws.y + 50, [
      ["Greeter", "hello's gateway"],
      ["Nature", "build-astro"],
      ["NoteActions", "notes-export"],
      ["RecentNotes", "markdown"],
    ]),
    group(R.x, row2.y, half, row2.h, "registry", "Project `project://site`", "level project"),
    note(R.x + 16, row2.y + 64, [
      "`.project/manifest.json`: natures,",
      "builders, settings. Its parent is the",
      "workspace; its files are resources.",
    ]),
    group(
      R.x + half + 10,
      row2.y,
      half,
      row2.h,
      "registry",
      "Mount `mount://notes`",
      "level mount",
    ),
    part(R.x + half + 20, row2.y + 55, half - 20, 54, "adapter", "ProjectFiles", [
      "system.files: a FilesApi",
    ]),
    group(
      R.x,
      row3.y,
      R.w,
      row3.h,
      "registry",
      "Resource `resource://notes/docs/a.md`",
      "level resource · its `mime`: text/markdown",
    ),
    chips(row3.y + 50, [
      ["FileContent", "system.files"],
      ["Content", "system.files"],
      ["Outline", "markdown"],
      ["html view", "markdown"],
    ]),
    // get walks up: resource -> mount -> workspace; project -> workspace
    arrow(
      [
        [R.x + half + 10 + half / 2, row3.y],
        [R.x + half + 10 + half / 2, row2.y + row2.h],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [R.x + half + 10 + half / 2, row2.y],
        [R.x + half + 10 + half / 2, ws.y + ws.h],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [R.x + half / 2, row2.y],
        [R.x + half / 2, ws.y + ws.h],
      ],
      { kind: "lookup" },
    ),
    // the server parts some providers call
    part(S.x, PLACES.top, S.w, 110, "server", "hello's server part", ["behind the gateway"], dim),
    part(S.x, ws.y + 35, S.w, 80, "server", "markdown's server part", ["the recent list"]),
    part(S.x, row2.y + 35, S.w, 80, "server", "system.files' server part", [
      "the mounts' storages",
    ]),
    arrow(
      [
        [R.right - 10, ws.y + 78],
        [S.x, ws.y + 78],
      ],
      { kind: "rpc" },
    ),
    arrow(
      [
        [R.right - 10, row2.y + 82],
        [S.x, row2.y + 82],
      ],
      { kind: "rpc" },
    ),
    note(S.x, row3.y + 20, [
      "`FileContent` has no server",
      "part of its own: it asks its",
      "mount's `ProjectFiles`, which",
      "calls system.files' instance.",
    ]),
    note(C.x, h - 34, [
      "Level 2, the registry band. A resource's parent is its mount, a mount's and a project's the workspace: `get` asks a handle's level first, then walks up. Providers are chosen by level, then MIME type or extension, then priority.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "03-workspace-tree",
    W,
    h,
    "Level 2: the workspace tree, the handles adapters are provided on",
    "The lanes of the overview; the views, commands and adapters columns stay in place, dimmed, and a command's ctx.get(Token) goes down into the registry band, zoomed here into the workspace tree. At the top, the workspace, workspace://alice/notes, with providers at the workspace level: hello's gateway Greeter, a Nature from build-astro, NoteActions from notes-export and RecentNotes from markdown, which calls markdown's server part over RPC. Under it, a project, project://site, defined by its .project/manifest.json, whose parent is the workspace and whose files are resources of their mount; and a mount, mount://notes, where system.files provides ProjectFiles, a FilesApi that calls system.files' server part over RPC. At the bottom, a resource, resource://notes/docs/a.md, of MIME type text/markdown, with FileContent and Content from system.files and, matched by MIME type, markdown's Outline and its html view. Lookup arrows go up: from the resource to its mount, from the mount and the project to the workspace: get asks the handle's own level first, then its parent.",
    content,
  );
}

// ---- 03-resource-views: a view opened through its providers -------------------------------------

{
  const h = 600;
  const reg = 430;
  const PF = { y: 100, h: 62 }; // ProjectFiles, on the mount
  const FC = { y: 174, h: 62 }; // FileContent, on the resource
  const HV = { y: 254, h: 140 }; // markdown's html view
  const content = [
    lanes(h, {
      focus: ["runtime", "server"],
      subtitles: { runtime: "a view of a resource", server: "where its bytes are" },
    }),
    backdrop(),
    part(views.x, PLACES.top, views.w, 120, "view", "Rendition viewer", [
      "the workbench: a",
      "view URI, read-only,",
      "follows its file",
    ]),
    part(commands.x, PLACES.top, commands.w, HV.y + HV.h - PLACES.top, "command", "Opener", [
      "a command, a view's",
      "`load`, the viewer:",
      "",
      "`ws.resolve(`",
      '`  "resource+html:`',
      '`  //notes/a.md")`',
      "`  .open()`",
      "",
      "or `resource.view(`",
      '`  "html").open()`',
      "",
      "Open With:",
      "`.openWith(id)`",
    ]),
    arrow(
      [
        [views.right, 150],
        [commands.x, 150],
      ],
      { kind: "call" },
    ),
    part(adapters.x, PF.y, adapters.w, PF.h, "other", "ProjectFiles", ["system.files, mount"]),
    part(adapters.x, FC.y, adapters.w, FC.h, "other", "FileContent", ["system.files: `text()`"]),
    part(adapters.x, HV.y, adapters.w, HV.h, "adapter", "Html view", [
      "markdown's:",
      "`view: Html`",
      "`mime: text/markdown`",
      "`open(params, ctx)`",
      "a chain: its `ctx`",
      "`.open(OtherView)`",
    ]),
    part(R.x, reg, R.w, 64, "registry", "Registry · the resource `resource://notes/a.md`", [
      '`registry.views(resource, "html")`, best first; a declining `create` is skipped',
      "with `cache: true`: one result per (provider, view, params, version, revision)",
    ]),
    // 1 resolve; 2 match; 3 create; 4 open; 5 read; 6 rpc; 7 the rendition
    arrow(
      [
        [commands.cx, HV.y + HV.h],
        [commands.cx, reg],
      ],
      { kind: "call" },
    ),
    badge(1, commands.cx + 16, (HV.y + HV.h + reg) / 2, "call"),
    badge(2, R.right - 50, reg + 17, "lookup"),
    arrow(
      [
        [adapters.cx, reg],
        [adapters.cx, HV.y + HV.h],
      ],
      { kind: "lookup" },
    ),
    badge(3, adapters.cx + 16, (HV.y + HV.h + reg) / 2, "lookup"),
    arrow(
      [
        [commands.right, HV.y + 40],
        [adapters.x, HV.y + 40],
      ],
      { kind: "call" },
    ),
    badge(4, 658, HV.y + 24, "call"),
    arrow(
      [
        [adapters.cx, HV.y],
        [adapters.cx, FC.y + FC.h],
      ],
      { kind: "lookup" },
    ),
    badge(5, adapters.cx + 18, (HV.y + FC.y + FC.h) / 2, "lookup"),
    arrow(
      [
        [adapters.cx, FC.y],
        [adapters.cx, PF.y + PF.h],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [R.right, 130],
        [S.x, 130],
      ],
      { kind: "rpc" },
    ),
    badge(6, 838, 114, "rpc"),
    arrow(
      [
        [adapters.x, HV.y + 110],
        [commands.right, HV.y + 110],
      ],
      { kind: "call" },
    ),
    badge(7, 658, HV.y + 94, "call"),
    // the server part
    part(S.x, PLACES.top, S.w, 110, "server", "system.files' server part", [
      "opens the mount's storage",
      "(`f.server.rpc`)",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Storage", ["SQLite, a folder, S3"]),
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    note(C.x, h - 52, [
      "1 resolve the URI to the resource and the view; 2 the registry lists the view's providers, best first; 3 the first that does not decline creates the view; 4 `open(params, context)`;",
      "5 it reads through `FileContent`, which asks the mount's `ProjectFiles`; 6 that calls system.files' server part over RPC; 7 the opener gets a cloneable `Rendition` { mime, body }.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "03-resource-views",
    W,
    h,
    "Level 2: a resource view opened through its providers, in seven steps",
    "The lanes of the overview, with the clients, the edge and the host services dimmed. An opener in the commands column (a command, a view's load, or the workbench's rendition viewer in the views column) resolves resource+html://notes/a.md and opens it. Step 1: the URI resolves to the resource and the view named html. Step 2: the registry lists the providers of that view for the resource, best first; one whose create declines is skipped. Step 3: the first one, markdown's html view, matched by the MIME type text/markdown, creates the view adapter. Step 4: the kernel calls open(params, context); a view may open other views through its context, a chain the kernel checks for cycles. Step 5: the view reads the note through FileContent, which asks its mount's ProjectFiles. Step 6: ProjectFiles calls system.files' server part over RPC, which reads the mount's storage. Step 7: the opener gets a cloneable rendition, { mime, body }; with cache: true the kernel keeps one result per provider, view, parameters, resource version and registry revision.",
    content,
  );
}

// ---- 03-extension-points: one token, many providers ---------------------------------------------

{
  const h = 600;
  const reg = 450;
  const rows = [100, 182, 264, 346];
  const content = [
    lanes(h, {
      focus: ["runtime", "server"],
      subtitles: { runtime: "one token, many providers", server: "a builder's own state" },
    }),
    backdrop(),
    part(views.x, PLACES.top, views.w, 120, "view", "Notes view", [
      "one button per",
      "`NoteActions`",
      "provider",
    ]),
    part(commands.x, PLACES.top, commands.w, 120, "command", "Build", [
      "`specs()`: every",
      "`Builder` provider,",
      "`p.create(ws)`",
    ]),
    part(commands.x, 236, commands.w, 120, "command", "Natures", [
      "system.files:",
      "every `Nature`,",
      "`detect(listing)`",
    ]),
    part(adapters.x, rows[0], adapters.w, 70, "adapter", "Builder", ["build-astro"]),
    part(adapters.x, rows[1], adapters.w, 70, "adapter", "Builder", ["build-bundle, …"]),
    part(adapters.x, rows[2], adapters.w, 70, "adapter", "Nature", ["build-astro"]),
    part(adapters.x, rows[3], adapters.w, 70, "adapter", "NoteActions", ["notes-export"]),
    part(R.x, reg, R.w, 64, "registry", "Registry · the workspace", [
      "`registry.match(workspace, Token.id)`: every provider of the token, best first",
      "`workspace.get(Token)` would give only the best one",
    ]),
    // the readers ask the registry for every provider
    arrow(
      [
        [views.cx, 220],
        [views.cx, reg],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [commands.right, 160],
        [658, 160],
        [658, reg],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [commands.cx, 356],
        [commands.cx, reg],
      ],
      { kind: "lookup" },
    ),
    // the registry answers with the providers
    arrow(
      [
        [adapters.cx, reg],
        [adapters.cx, rows[3] + 70],
      ],
      { kind: "lookup", label: "all of them", at: [adapters.cx, reg - 12] },
    ),
    // a builder's pipeline calls its own server part
    part(S.x, PLACES.top, S.w, 110, "server", "build-astro's server part", [
      "engines' state, builds",
      "in a loaded Worker",
      "(`f.server.build`)",
    ]),
    arrow(
      [
        [R.right, 135],
        [S.x, 135],
      ],
      { kind: "rpc" },
    ),
    tag(838, 121, "RPC"),
    note(S.x, 410, [
      "Planned: a Nature's and a",
      "Builder's facts (id, title,",
      "fragments) as data on",
      "`provide`, for the catalog.",
    ]),
    note(C.x, h - 34, [
      "Level 2, an extension point. A token many fragments provide at the workspace; its reader lists every provider with `registry.match` and calls each one's `create`: the build family's builders and natures, notes' actions.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "03-extension-points",
    W,
    h,
    "Level 2: an extension point, one token with many providers",
    "The lanes of the overview, with the clients, the edge and the host services dimmed. In the adapters column, four providers at the workspace level, from several fragments: a Builder from build-astro, a Builder from build-bundle and others, a Nature from build-astro, and NoteActions from notes-export. Their readers ask the registry for all of them with registry.match(workspace, Token.id), best first, where workspace.get(Token) would give only the best: the notes view shows one button per NoteActions provider; the build fragment's specs() calls each Builder provider's create; system.files' natures run each Nature's detect over a project's listing. A builder's pipeline calls its own server part over RPC: build-astro keeps its engines' state and builds in a loaded Worker. Planned: a Nature's and a Builder's facts declared as data on provide, so a catalog reads them without loading the code.",
    content,
  );
}
