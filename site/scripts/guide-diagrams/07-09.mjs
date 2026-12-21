// The fragment guide's diagrams of pages 07, 08 and 09 (docs/guide/07-runtime-and-server-rpc.md,
// 08-loading-and-catalogs.md, 09-testing-and-demos.md):
//   07-rpc.svg          the boundary between the app runtime and the server parts zoomed: the
//                       gateway, the link, the envelope, the clone, the answer, events and ctx.ask
//   07-caller.svg       who a call acts as: a view's action, an agent's tool call, a view's load,
//                       asRuntime()
//   07-wake.svg         numbered: the first call links and wakes an instance, later calls go
//                       direct, a move (owner events) and the one safe retry
//   08-loading.svg      the host lane zoomed: the archive store and the catalog; the three load
//                       arrows into the page, the app runtime's supervisor and the fragment's
//   08-catalog.svg      numbered: an install while the runtime runs, what is read as data and
//                       what loads as code
//   09-test-harness.svg a test in the clients lane driving commands; the harness standing in for
//                       the edge and the host
// All keep the overview's lanes and places (l0-l1.mjs, PLACES) and dim what is out of focus.

import {
  arrow,
  badge,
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
const dim = { dim: true };

/** The parts of the overview this page does not zoom into, in their places, dimmed. */
const clientsDim = () => [
  part(C.x, 100, C.w, 80, "client", "Page", ["draws A2UI"], dim),
  part(C.x, 210, C.w, 80, "client", "AI agent · MCP", ["commands as tools"], dim),
  part(C.x, 320, C.w, 80, "client", "Program", ["JSON API, HTTP"], dim),
];
const edgeDim = (lines = ["checks the", "caller's", "token"]) =>
  part(E.x, 100, E.w, 300, "edge", "Edge", lines, dim);
const hostDim = ({ workflows = true, catalog = true, archive = true } = {}) => [
  part(H.x, 100, H.w, 110, "workflow", "Workflows", ["run by the host's", "engine"], {
    dim: workflows,
  }),
  part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["fragments on offer"], {
    dim: catalog,
  }),
  part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", ["fragments' code", "by hash"], {
    dim: archive,
  }),
];
const registryBand = (title, line, o = {}) =>
  part(R.x, PLACES.registry, R.w, 54, "registry", title, [line], o);

// ---- 07-rpc: the boundary between the runtime half and the server part --------------------------

{
  const h = 640;
  const content = [
    lanes(h, {
      focus: ["runtime", "server"],
      subtitles: {
        runtime: "the runtime half: its gateway",
        server: "the server part: its methods",
      },
    }),
    ...clientsDim(),
    edgeDim(),
    // the app runtime: views and commands out of focus, the gateway in it
    part(
      views.x,
      100,
      views.w,
      190,
      "view",
      "View hub",
      ["reloads the views", "that declare a", "change (`on`)"],
      dim,
    ),
    part(
      commands.x,
      100,
      commands.w,
      190,
      "command",
      "Commands",
      ["`ctx.get(Greeter)`", "`  .greet(who)`"],
      dim,
    ),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Gateway", [
      '`forward("greet",…)`',
      "`f.server`: acts as",
      "the caller",
      "`f.on(listener)`",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", ["their adapters"], dim),
    registryBand("Registry", "contributions by typed token", dim),
    arrow(
      [
        [commands.right, 160],
        [adapters.x, 160],
      ],
      { kind: "lookup", dim: true },
    ),
    // the RPC out, the answer, the events and the asks back
    arrow(
      [
        [adapters.right, 130],
        [S.x, 130],
      ],
      { kind: "rpc" },
    ),
    badge(1, 838, 118, "rpc"),
    arrow(
      [
        [S.x, 158],
        [adapters.right, 158],
      ],
      { kind: "rpc" },
    ),
    badge(2, 838, 146, "rpc"),
    arrow(
      [
        [S.x, 186],
        [adapters.right, 186],
      ],
      { kind: "emit" },
    ),
    badge(3, 838, 174, "emit"),
    arrow(
      [
        [S.x, 206],
        [adapters.right, 206],
      ],
      { kind: "rpc" },
    ),
    badge(4, 838, 218, "rpc"),
    note(S.x, 400, ["1 the call   2 the answer", "3 `ctx.emit`   4 `ctx.ask`"], { size: 11.5 }),
    // the runtime republishes a typed change to the views that declare it
    arrow(
      [
        [adapters.x, 200],
        [658, 200],
        [658, 332],
        [420, 332],
        [420, 290],
      ],
      {
        kind: "emit",
        label: "typed change: republished",
        at: [560, 332],
      },
    ),
    // the server part
    part(S.x, 100, S.w, 110, "server", "Server part", [
      "`greet(ctx, name)`",
      "`ctx.envelope` · `ctx.access`",
      "`ctx.emit` · `ctx.ask`",
    ]),
    part(
      S.x + 20,
      PLACES.storage,
      S.w - 20,
      54,
      "storage",
      "Storage",
      ["`ctx.state` · `ctx.storage`"],
      dim,
    ),
    part(
      S.x + 20,
      PLACES.keyed,
      S.w - 26,
      72,
      "keyed",
      "Keyed instances",
      ["the same envelope"],
      dim,
    ),
    ...hostDim(),
    // the zoom: the RPC arrow above, in detail
    note(
      R.x,
      432,
      ["The RPC above, in detail: what the link adds to each call, and what crosses."],
      {
        fill: "#5236b8",
        size: 12,
      },
    ),
    part(views.x, 446, views.w, 150, "runtime", "Values", [
      "arguments and",
      "results are cloned:",
      "plain data, `Date`,",
      "`Uint8Array`, `Map`",
      "no functions,",
      "classes or stubs",
    ]),
    part(commands.x, 446, commands.w, 150, "runtime", "The envelope", [
      "`appRuntime`",
      "`principal` · `teams`",
      "`role` · `agent`",
      "set by the runtime",
      "from the verified",
      "token; none: itself",
    ]),
    part(adapters.x, 446, adapters.w, 150, "runtime", "The link", [
      "names the instance",
      "`<runtime>/<id>`",
      "`  [:<key>]`",
      "calls `invoke`:",
      "method, args,",
      "envelope, key",
    ]),
    arrow(
      [
        [commands.right, 520],
        [adapters.x, 520],
      ],
      { kind: "call" },
    ),
    arrow(
      [
        [adapters.right, 520],
        [S.x, 520],
      ],
      { kind: "rpc" },
    ),
    part(S.x, 446, S.w, 150, "server", "`FragmentCell.invoke`", [
      "finds the server method",
      "builds its context:",
      "`ctx.envelope`, `ctx.key`,",
      "`ctx.access.check(uris)`",
      "registers a new key",
      "in the main instance",
    ]),
    note(
      H.x,
      470,
      ["Errors cross as", "a message only:", "a declared one", "travels as data", "(`failed(…)`)"],
      {
        size: 11.5,
      },
    ),
  ].join("");
  writeSvg(
    OUT,
    "07-rpc",
    W,
    h,
    "The runtime half and the server part over RPC",
    "The boundary between the app runtime lane and the server parts lane, zoomed; the clients, the edge, the views, the commands, the registry and the host services are dimmed in their places. In the adapters column, the fragment's gateway forwards each method to the server part as the caller and listens for its events. Four arrows cross the boundary: 1, the call, an RPC; 2, the answer; 3, an event the server part emits; 4, a question the server part asks its runtime half. A typed change the server part emits is republished by the runtime to the views that declare it. Under the registry, the RPC in detail: the values are cloned (plain data, dates, bytes, maps; no functions, classes or stubs); the envelope names the app runtime, the principal, its teams, role and agent, set by the runtime from the verified token, or nothing but the runtime for the runtime's own work; the link names the instance, the app runtime then the fragment id then an optional key, and calls invoke with the method, arguments, envelope and key. In the server part, FragmentCell.invoke finds the method, builds its context with the envelope, the key and the access check, and registers a new key in the main instance. Errors cross as a message only; a declared error travels as data.",
    content,
  );
}

// ---- 07-caller: who a call acts as --------------------------------------------------------------

{
  const h = 520;
  const content = [
    lanes(h, {
      focus: ["clients", "edge", "runtime", "server"],
      subtitles: {
        clients: "who is calling",
        edge: "proves who",
        runtime: "carries the caller",
        server: "sees the envelope",
      },
    }),
    part(C.x, 100, C.w, 80, "client", "Page: alice", ["clicks Greet", "in the Hello view"]),
    part(C.x, 210, C.w, 80, "client", "Agent for alice", ["calls the tool", "`greet`"]),
    part(C.x, 320, C.w, 80, "client", "Program", ["JSON API, HTTP"], dim),
    part(E.x, 100, E.w, 300, "edge", "Edge", [
      "verifies",
      "the Biscuit",
      "token:",
      "the caller",
      "",
      "an agent's",
      "token is",
      "narrowed",
    ]),
    arrow(
      [
        [C.right, 140],
        [E.x, 140],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [C.right, 250],
        [E.x, 250],
      ],
      { kind: "http" },
    ),
    arrow(
      [
        [C.right, 360],
        [E.x, 360],
      ],
      { kind: "http", dim: true },
    ),
    part(views.x, 100, views.w, 190, "view", "View hub", [
      "`load`: as the",
      "runtime (one view",
      "object, every",
      "connection)",
      "an action: as",
      "the connection's",
      "caller",
    ]),
    part(commands.x, 100, commands.w, 190, "command", "Commands", [
      "run as",
      "`scope.caller`",
      "`ctx.get(Token)`:",
      "the adapter made",
      "for that caller",
      "nested commands:",
      "the same caller",
    ]),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Gateway", [
      "`f.server`:",
      "as the caller",
      "`f.asRuntime()`",
      "`  .server`: runtime",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", ["as the same caller"]),
    registryBand("Registry", "`create(handle, { caller })`: an adapter per caller", dim),
    arrow(
      [
        [E.right, 150],
        [views.x, 150],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [E.cx, 100],
        [E.cx, 86],
        [commands.cx, 86],
        [commands.cx, 100],
      ],
      { kind: "http", label: "tool call: as the agent", at: [450, 86] },
    ),
    arrow(
      [
        [views.right, 160],
        [commands.x, 160],
      ],
      { kind: "call" },
    ),
    tag(482, 128, "run"),
    arrow(
      [
        [commands.right, 160],
        [adapters.x, 160],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [380, 290],
        [380, 306],
        [730, 306],
        [730, 290],
      ],
      { kind: "lookup", label: "`load`: `ctx.get` as the runtime", at: [520, 306] },
    ),
    // two RPCs: as the caller, as the runtime
    arrow(
      [
        [adapters.right, 140],
        [S.x, 140],
      ],
      { kind: "rpc" },
    ),
    arrow(
      [
        [adapters.right, 190],
        [S.x, 190],
      ],
      { kind: "rpc" },
    ),
    part(S.x, 100, S.w, 110, "server", "Server part", [
      "`ctx.envelope`: `principal` alice,",
      "`role` editor, `agent` if any",
      "or `{ appRuntime }` alone",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Access check", [
      "`ctx.access.check(uris)`",
    ]),
    part(
      S.x + 20,
      PLACES.keyed,
      S.w - 26,
      72,
      "keyed",
      "Keyed instances",
      ["the caller's envelope", "too"],
      dim,
    ),
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    ...hostDim(),
    note(C.x, 440, [
      "A call acts as its caller unless the code asks for the runtime. Without a principal, the server part's access check allows everything: it is the runtime's own work.",
      "A job a call starts is that caller's; a view's `load` and `f.asRuntime()` see what the runtime sees, so their results must not leak one member's data to another.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "07-caller",
    W,
    h,
    "Who a call to the server part acts as",
    "Two callers in the clients lane: alice's page, clicking Greet in the Hello view, and an agent acting for alice, calling the greet tool. The edge verifies each one's Biscuit token; an agent's token is narrowed. In the app runtime, a view's action runs as the connection's caller, while a view's load runs as the runtime, since one view object serves every connection. A command runs as scope.caller and gets, with ctx.get, the adapter made for that caller; nested commands keep the caller; other fragments' adapters act as the same caller. The gateway's f.server acts as the caller; f.asRuntime().server acts as the runtime. Two RPC arrows reach the server part: one as alice, one as the runtime. The server part sees the envelope: the principal alice, her role and the agent if any, or only the app runtime. Its ctx.access.check applies the principal's rules. Keyed instances get the caller's envelope too.",
    content,
  );
}

// ---- 07-wake: a lazy link, the first call, a move and the one safe retry ------------------------

{
  const h = 640;
  const linkY = 446;
  const movedY = 446;
  const content = [
    lanes(h, {
      focus: ["runtime", "server", "host"],
      subtitles: {
        runtime: "links made on the first call",
        server: "asleep until called",
        host: "routes by name",
      },
    }),
    ...clientsDim(),
    edgeDim(),
    part(views.x, 100, views.w, 190, "view", "View hub", ["`load`"], dim),
    part(commands.x, 100, commands.w, 190, "command", "Commands", [
      "`ctx.get(Greeter)`",
      "`  .greet(who)`",
      "",
      "a keyed one:",
      "`f.instance(key)`",
      "`  .server.settle()`",
    ]),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Gateway", [
      "a stand-in: no",
      "link until its",
      "first call",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", [], dim),
    registryBand("Registry", "contributions registered on wake; instances not woken", dim),
    arrow(
      [
        [commands.right, 160],
        [adapters.x, 160],
      ],
      { kind: "lookup" },
    ),
    badge(1, 658, 146, "lookup"),
    // 2: the first call: the link is made, the name routed, the instance woken
    arrow(
      [
        [adapters.right, 128],
        [S.x, 128],
      ],
      { kind: "rpc" },
    ),
    badge(2, 838, 116, "rpc"),
    part(S.x, 100, S.w, 110, "server", "Fragment instance", [
      "`<user>/<app>/<fragment>`",
      "asleep: no memory, its storage",
      "kept; woken by the call",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Storage", ["read back on wake"]),
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    badge(3, S.cx + 26, 217, "plain"),
    arrow(
      [
        [S.x, 164],
        [adapters.right, 164],
      ],
      { kind: "rpc" },
    ),
    badge(4, 838, 176, "rpc"),
    arrow(
      [
        [adapters.right, 198],
        [S.x, 198],
      ],
      { kind: "rpc" },
    ),
    badge(5, 838, 210, "rpc"),
    part(S.x + 20, PLACES.keyed, S.w - 26, 72, "keyed", "Keyed instance", [
      "`<…>/<fragment>:<key>`",
      "linked the same way",
    ]),
    // the host: placement and owner events (planned)
    part(H.x, 100, H.w, 110, "workflow", "Workflows", [], dim),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", [], dim),
    part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", [], dim),
    part(
      H.x,
      400,
      H.w,
      124,
      "registry",
      "Placement",
      [
        "each name has a",
        "target node; on a",
        "move or a failure:",
        "owner events",
        "`moved` · `down`",
      ],
      { dashed: true },
    ),
    // a move: the same instance on its new node (planned)
    part(
      S.x,
      movedY,
      S.w - 30,
      84,
      "server",
      "The same instance",
      ["on its new node, with", "its storage and alarm"],
      { dashed: true },
    ),
    part(
      adapters.x,
      linkY,
      adapters.w,
      120,
      "runtime",
      "Link layer",
      [
        "a link per instance",
        "dropped on `moved`",
        "or `down`; retries",
        "once: a read, or a",
        "write with a call id",
      ],
      { dashed: true },
    ),
    arrow(
      [
        [H.cx, 524],
        [H.cx, 596],
        [adapters.cx, 596],
        [adapters.cx, linkY + 120],
      ],
      { kind: "emit", label: "`moved` · `down`", at: [980, 596] },
    ),
    badge(6, 1070, 596, "emit"),
    arrow(
      [
        [adapters.right, 488],
        [S.x, 488],
      ],
      { kind: "rpc" },
    ),
    badge(7, 838, 476, "rpc"),
    note(R.x, 432, ["Planned (ADR generic-fragment-do, point 10): the dashed parts."], {
      fill: "#5236b8",
      size: 12,
    }),
    note(
      views.x,
      470,
      [
        "1 the adapter, by token",
        "2 first call: link, route,",
        "   wake",
        "3 storage read back",
        "4 the answer",
        "5 later calls: direct",
        "6 a move: owner event",
        "7 one retry, if safe",
      ],
      {
        size: 11.5,
      },
    ),
  ].join("");
  writeSvg(
    OUT,
    "07-wake",
    W,
    h,
    "A call that wakes an instance, and a call after a move",
    "Seven numbered steps across the app runtime, the server parts and the host services lanes; the clients, the edge and the views are dimmed. 1: a command gets the gateway by token; the gateway is a stand-in with no link until its first call. 2: the first call makes the link, the host routes the instance's name and wakes the instance, which was asleep with its storage kept. 3: the instance reads its storage back. 4: the answer returns. 5: later calls go directly to the awake instance. A keyed instance, named with a colon and a key after the fragment id, is linked the same way, through f.instance(key). Dashed, planned by the generic-fragment-do decision, point 10: placement in the host lane gives each name a target node and sends owner events, moved and down, on a move or a failure; 6: the event reaches the runtime's link layer, which drops its link to that instance; 7: the call is retried once, only if it is a read or a write with a call id, and reaches the same instance on its new node with its storage and alarm.",
    content,
  );
}

// ---- 08-loading: where the code comes from ------------------------------------------------------

{
  const h = 640;
  const content = [
    lanes(h, {
      focus: ["clients", "runtime", "server", "host"],
      subtitles: {
        clients: "client halves",
        runtime: "`AppRuntimeDO`: runtime halves",
        server: "`FragmentDO`: one server part",
        host: "catalog · archives",
      },
    }),
    part(C.x, 100, C.w, 110, "client", "Page", [
      "imports the",
      "client halves of",
      "the runtime's",
      "fragments",
    ]),
    part(C.x, 222, C.w, 70, "client", "`client.ts`", ["one per fragment", "that has one"], {
      dashed: true,
    }),
    part(C.x, 320, C.w, 80, "client", "AI agent · MCP", ["loads no code"], dim),
    edgeDim(["no", "fragment", "code"]),
    part(
      views.x,
      100,
      views.w,
      190,
      "view",
      "View hub",
      ["view types of", "the loaded", "runtime halves"],
      dim,
    ),
    part(
      commands.x,
      100,
      commands.w,
      190,
      "command",
      "Commands",
      ["from the", "runtime halves"],
      dim,
    ),
    part(
      adapters.x,
      100,
      adapters.w,
      120,
      "adapter",
      "Adapters",
      ["from the", "runtime halves"],
      dim,
    ),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", [], dim),
    registryBand(
      "Registry: one runtime half per installed fragment",
      "`contribute(...)` each, in `requires` order, when the runtime wakes",
    ),
    part(
      R.x,
      440,
      R.w,
      92,
      "runtime",
      "One dynamic worker: code id `runtime@<repository version>`",
      [
        "the shared modules (the kernel's declaration API) and every installed runtime half",
        "a new repository version (install, upgrade, remove) restarts it",
      ],
      { dashed: true },
    ),
    part(
      S.x,
      100,
      S.w,
      110,
      "server",
      "Server part",
      [
        "a facet of its `FragmentDO`",
        "code id `<id>@<server hash>`",
        "one dynamic worker per object",
      ],
      { dashed: true },
    ),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Storage", [
      "kept across code changes",
    ]),
    part(S.x + 20, PLACES.keyed, S.w - 26, 72, "keyed", "Keyed instances", ["the same code id"]),
    part(
      S.x,
      440,
      S.w,
      92,
      "server",
      "`FragmentDO` keeps",
      [
        "the alarm, the envelope and access",
        "checks, the key registry, the purge;",
        "a new hash restarts the facet",
      ],
      { dashed: true },
    ),
    part(H.x, 100, H.w, 110, "workflow", "Workflows", ["one class per host"], dim),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["ids, versions"]),
    part(H.x, PLACES.archive, H.w, 100, "archive", "Archive store", [
      "by id and hash",
      "a module per half:",
      "`.`, `./server`,",
      "`./client`",
    ]),
    // the three load arrows
    arrow(
      [
        [H.x + 30, PLACES.archive + 100],
        [H.x + 30, 420],
        [S.cx + 40, 420],
        [S.cx + 40, 382],
      ],
      { kind: "load", label: "`./server`", at: [1050, 420] },
    ),
    arrow(
      [
        [H.x + 60, PLACES.archive + 100],
        [H.x + 60, 560],
        [R.cx, 560],
        [R.cx, 532],
      ],
      { kind: "load", label: "`.` (the runtime halves)", at: [760, 560] },
    ),
    arrow(
      [
        [H.x + 90, PLACES.archive + 100],
        [H.x + 90, 590],
        [E.cx, 590],
        [E.cx, 306],
        [C.cx, 306],
        [C.cx, 292],
      ],
      { kind: "load", label: "`./client`, through the edge", at: [500, 590] },
    ),
    arrow(
      [
        [H.cx, PLACES.catalog + 54],
        [H.cx, PLACES.archive],
      ],
      { kind: "plain" },
    ),
    note(C.x, 616, [
      "Dashed: planned (ADR generic-fragment-do). Today the halves are compiled into the host's Worker; the catalog pairs them with `withServer`.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "08-loading",
    W,
    h,
    "Where a fragment's code is loaded from",
    "The host services lane zoomed: the catalog lists fragment ids and versions, and the archive store keeps each fragment's code by id and content hash, with a module per half: the runtime half at the package entry dot, the server part at ./server, the client half at ./client. Three dotted brown load arrows leave the archive store. ./server goes into the server part, which runs in a facet of its FragmentDO, under the code id of its fragment id and server hash, one dynamic worker per object; its storage is kept across code changes, and keyed instances run the same code id. The dot entry goes into the app runtime, whose AppRuntimeDO loads one dynamic worker with the code id runtime at the repository version: the shared modules and every installed runtime half; a new repository version restarts it; each runtime half is contributed to the registry in requires order when the runtime wakes. ./client goes, through the edge, to the page, which imports the client half of each fragment that has one. AI agents load no code. The FragmentDO keeps the alarm, the envelope and access checks, the key registry and the purge, and restarts the facet on a new hash. The dashed parts are planned; today the halves are compiled into the host's Worker and paired by the catalog with withServer.",
    content,
  );
}

// ---- 08-catalog: an install while the runtime runs ----------------------------------------------

{
  const h = 600;
  const content = [
    lanes(h, {
      focus: ["clients", "edge", "runtime", "server", "host"],
      subtitles: {
        clients: "the owner",
        runtime: "resolves, commits, contributes",
        server: "woken on its first call",
        host: "data first, code after",
      },
    }),
    part(C.x, 100, C.w, 80, "client", "Owner's page", ["installs tally"]),
    part(C.x, 210, C.w, 80, "client", "AI agent", ["may propose an", "install, never do it"]),
    part(C.x, 320, C.w, 80, "client", "Program", [], dim),
    part(E.x, 100, E.w, 300, "edge", "Edge", [
      "checks the",
      "owner's",
      "token",
      "",
      "installs",
      "need",
      "`admin`",
    ]),
    arrow(
      [
        [C.right, 140],
        [E.x, 140],
      ],
      { kind: "http" },
    ),
    badge(1, 187, 126, "http"),
    part(views.x, 100, views.w, 190, "view", "View hub", [
      "5 its view types",
      "join; open views",
      "keep running",
    ]),
    part(commands.x, 100, commands.w, 190, "command", "`install(id)`", [
      "2 consent, then",
      "resolution: the",
      "fragment and what",
      "it `requires`",
      "",
      "5 its commands",
      "join",
    ]),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Adapters", [
      "5 its gateway",
      "joins: a stand-in",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", ["unchanged"]),
    registryBand(
      "Registry",
      "3 the new registry assembled first; 4 the configuration saved only if it holds together",
    ),
    arrow(
      [
        [E.cx, 100],
        [E.cx, 86],
        [commands.cx, 86],
        [commands.cx, 100],
      ],
      { kind: "http", label: "`install` (a runtime method)", at: [450, 86] },
    ),
    // data from the catalog
    arrow(
      [
        [H.x, 250],
        [1092, 250],
        [1092, 420],
        [470, 420],
        [470, PLACES.registry + 54],
      ],
      { kind: "plain", label: "data: id, version, `requires`, contributions", at: [760, 420] },
    ),
    badge(2, 1092, 236, "plain"),
    // code: the runtime half on install, the server part on its first call
    arrow(
      [
        [H.x + 60, PLACES.archive + 72],
        [H.x + 60, 470],
        [R.cx, 470],
        [R.cx, PLACES.registry + 54],
      ],
      { kind: "load", label: "the runtime half", at: [760, 470] },
    ),
    badge(5, 1160, 470, "load"),
    part(S.x, 100, S.w, 110, "server", "tally's instance", [
      "none until its first call",
      "`<runtime>/org.statewalker.tally`",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Storage", [
      "empty, or kept from before",
    ]),
    part(S.x + 20, PLACES.keyed, S.w - 26, 72, "keyed", "Keyed instances", [], dim),
    arrow(
      [
        [R.right, 150],
        [S.x, 150],
      ],
      { kind: "rpc" },
    ),
    badge(6, 838, 136, "rpc"),
    arrow(
      [
        [H.x + 30, PLACES.archive + 72],
        [H.x + 30, 440],
        [S.cx + 40, 440],
        [S.cx + 40, 382],
      ],
      { kind: "load", label: "`./server`", at: [1050, 440] },
    ),
    badge(6, 1130, 440, "load"),
    part(H.x, 100, H.w, 110, "workflow", "Workflows", [], dim),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["what may be added"]),
    part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", ["by id and hash"]),
    note(C.x, 512, [
      "1 the owner asks · 2 the runtime reads the catalog as data, no code runs · 3 it assembles the new registry · 4 it saves the configuration (resolved",
      "section, repository version) · 5 the runtime half loads and contributes · 6 the server part loads and wakes on its first call. Remove runs the same steps backwards;",
      "the fragment's data stays unless the owner asks to remove it with its data. Upgrade swaps the code, then migrations run before the new code serves.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "08-catalog",
    W,
    h,
    "Installing a fragment while the app runtime runs",
    "Six numbered steps across all five lanes. 1: the owner, on the page, installs the tally fragment; the edge checks the owner's token, as installs need the admin level; an AI agent may propose an install but never make it. 2: the runtime's install method checks consent and resolves the fragment and what it requires, reading the catalog as data (id, version, requires, contributions) without running code. 3: it assembles the new registry first. 4: it saves the runtime configuration, its resolved section and repository version, only if the registry holds together. 5: the fragment's runtime half loads from the archive store and contributes: its commands, view types and its gateway, a stand-in, join; other fragments and open views keep running. 6: the server part loads and its instance wakes on its first call, with empty storage or the storage kept from an earlier install. Remove runs the same steps backwards and keeps the data unless the owner removes it with its data; an upgrade swaps the code, then migrations run before the new code serves.",
    content,
  );
}

// ---- 09-test-harness: a test driving commands, the harness for the edge and the host -------------

{
  const h = 560;
  const content = [
    lanes(h, {
      subtitles: {
        clients: "the test (vitest)",
        edge: "in process",
        runtime: "the fragment under test",
        server: "its instances, CellB",
        host: "`localHost`",
      },
    }),
    part(C.x, 100, C.w, 110, "client", "Test", [
      "`testApplication(`",
      "`  [l10n, hello])`",
      "`app.run(Greet, …)`",
      "`app.connect()`",
    ]),
    part(C.x, 222, C.w, 70, "client", "`Subscriber`", ["a view's model,", "`act`, `write`"]),
    part(C.x, 320, C.w, 80, "client", "Scenario", [
      "`run.ts <host>`:",
      "the same steps",
      "on every host",
    ]),
    part(E.x, 100, E.w, 300, "edge", "Edge", [
      "`fetch`: the",
      "real edge,",
      "in process",
      "",
      "a dev login",
      "per user",
    ]),
    arrow(
      [
        [C.right, 150],
        [E.x, 150],
      ],
      { kind: "http" },
    ),
    arrow(
      [
        [C.right, 257],
        [E.x, 257],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [C.right, 360],
        [E.x, 360],
      ],
      { kind: "http" },
    ),
    part(views.x, 100, views.w, 190, "view", "View hub", [
      "the Hello view",
      "on the test's",
      "connection",
    ]),
    part(commands.x, 100, commands.w, 190, "command", "Commands", [
      "`greet`, `greetings`",
      "checked as for",
      "every caller:",
      "`invalid-input`,",
      "declared errors",
    ]),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Gateway", [
      "the fragment's own",
      "adapter, unmocked",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Required", ["`L10n`, `Views`"]),
    registryBand(
      "A minimal application: the fragment and what it requires",
      "`fragmentPackage(dir)` pairs its `.` and `./server` entries and reads its version",
    ),
    arrow(
      [
        [E.right, 150],
        [views.x, 150],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [E.cx, 100],
        [E.cx, 86],
        [commands.cx, 86],
        [commands.cx, 100],
      ],
      { kind: "http", label: "`run`: through the edge", at: [450, 86] },
    ),
    arrow(
      [
        [views.right, 160],
        [commands.x, 160],
      ],
      { kind: "call" },
    ),
    arrow(
      [
        [commands.right, 160],
        [adapters.x, 160],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [R.right, 150],
        [S.x, 150],
      ],
      { kind: "rpc" },
    ),
    tag(838, 136, "RPC"),
    arrow(
      [
        [S.x, 196],
        [R.right, 196],
      ],
      { kind: "emit" },
    ),
    part(S.x, 100, S.w, 110, "server", "Fragment instance", [
      "CellB's Durable Object, in",
      "this Node process",
      "`app.sleep()`: every object evicted",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Storage", [
      "in memory, kept across sleep",
    ]),
    part(S.x + 20, PLACES.keyed, S.w - 26, 72, "keyed", "Keyed instances", ["the same harness"]),
    part(H.x, 100, H.w, 110, "workflow", "Workflows", [
      "run in process;",
      "a restart while",
      "one waits",
    ]),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["`newCatalog(...)`"]),
    part(
      H.x,
      PLACES.archive,
      H.w,
      72,
      "archive",
      "Archive store",
      ["none: imported", "from source"],
      dim,
    ),
    note(H.x, 410, [
      "Other hosts, the",
      "same scenario:",
      "workerd, CellB,",
      "Bun, a browser",
      "tab (`run.ts`)",
    ]),
    arrow(
      [
        [S.right, 150],
        [H.x, 150],
      ],
      { kind: "workflow" },
    ),
    note(C.x, 440, [
      "A test drives the fragment as every caller does: through its commands and its views, signed in through the edge. The harness is a real host (CellB in the test's",
      "Node process): nothing is mocked, so a test that passes here runs the same code a deployment runs. The scenario repeats the steps on every host.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "09-test-harness",
    W,
    h,
    "A fragment's test application: the test drives commands, the harness is the host",
    "All five lanes. In the clients lane, the test: testApplication with system.l10n and hello, app.run of a command, app.connect for a subscriber that reads a view's model, acts and writes; and the scenario, run by run.ts on each host. The edge is the real edge in process, host.fetch, with a development login. In the app runtime, a minimal application of the fragment under test and what it requires, paired by fragmentPackage from the package's dot and ./server entries with its version; the Hello view on the test's connection, the commands checked as for every caller, the fragment's own gateway unmocked, and the required L10n and Views. The server part runs as CellB's Durable Object in the test's Node process, its storage in memory and kept across app.sleep(), which evicts every object; keyed instances run on the same harness. The host lane: localHost runs Workflows in process, the catalog is newCatalog, and the same scenario runs on workerd, CellB, Bun and a browser tab through run.ts. Nothing is mocked.",
    content,
  );
}
