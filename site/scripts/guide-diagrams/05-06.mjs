// The fragment guide's diagrams of pages 05 (views and A2UI) and 06 (client components):
// 05-views.svg (the views column zoomed: the view hub, view objects, view types, and the
// connections it serves), 05-a2ui-exchange.svg (a surface opened, a field written, an action run,
// a change reloading the object, as numbered steps), 05-change-reload.svg (a change token from the
// server part to every view that declares it) and 06-client-half.svg (the clients lane zoomed: the
// page, its surfaces, its component registry and the fragments' client halves). Each keeps the
// places of l0-l1.mjs and dims what is out of its focus.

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
import { OUT } from "./out.mjs";

const W = 1280;
const { views, commands, adapters } = runtimeCols();
const C = inner("clients");
const E = inner("edge");
const R = inner("runtime");
const S = inner("server");
const H = inner("host");
/** l0-l1.mjs's PLACES.registry: the registry band's y. */
const REGISTRY = 352;

/** The server part and the host's parts, dimmed, where the overview puts them. */
const backdrop = ({ server = true, host = true } = {}) =>
  [
    server
      ? part(
          S.x,
          100,
          S.w,
          110,
          "server",
          "Server part",
          ["hello's: the count,", "the last name"],
          {
            dim: true,
          },
        )
      : "",
    server
      ? part(S.x + 20, 224, S.w - 20, 54, "storage", "Storage", ["`ctx.state`"], { dim: true })
      : "",
    host ? part(H.x, 100, H.w, 110, "workflow", "Workflows", ["greet-later"], { dim: true }) : "",
    host ? part(H.x, 224, H.w, 54, "registry", "Catalog", [], { dim: true }) : "",
    host ? part(H.x, 304, H.w, 72, "archive", "Archive store", [], { dim: true }) : "",
  ].join("");

// ---- 05-views: the views column zoomed ----------------------------------------------------------

{
  const h = 600;
  const content = [
    lanes(h, {
      focus: ["clients", "edge", "runtime"],
      subtitles: {
        clients: "every connection",
        edge: "one socket each",
        runtime: "the view hub and its objects",
        server: "state behind adapters",
        host: "not involved",
      },
    }),
    // clients: three subscribers of one view object
    part(C.x, 100, C.w, 70, "client", "Page, tab 1", ["draws the surface", "`hello`"]),
    part(C.x, 184, C.w, 70, "client", "Page, tab 2", ["the same surface,", "the same values"]),
    part(C.x, 268, C.w, 70, "client", "AI agent", ["reads and acts", "on the surface"]),
    part(E.x, 100, E.w, 238, "edge", "Edge", [
      "checks the",
      "token;",
      "admits a",
      "`runtime`",
      "connection",
      "(`read` at",
      "least)",
    ]),
    arrow(
      [
        [C.right, 135],
        [E.x, 135],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [C.right, 219],
        [E.x, 219],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [C.right, 303],
        [E.x, 303],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [E.right, 120],
        [views.x, 120],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [E.right, 136],
        [views.x, 136],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [E.right, 152],
        [views.x, 152],
      ],
      { kind: "a2ui" },
    ),
    // the views column, zoomed: hub, objects, types
    part(views.x, 100, views.w, 66, "view", "View hub", ["`serve` per", "connection"]),
    part(views.x, 174, views.w, 58, "view", "View object", ["`hello`: data, fields"]),
    part(views.x, 240, views.w, 50, "view", "View type", ["`viewType(...)`"]),
    // commands
    part(commands.x, 100, commands.w, 66, "command", "`ShowHello`", ["`Views.open(Hello)`"]),
    part(commands.x, 174, commands.w, 58, "command", "`Greet`", ["run by an action"]),
    part(commands.x, 240, commands.w, 50, "command", "Other commands", [], { dim: true }),
    arrow(
      [
        [commands.x, 133],
        [views.right, 133],
      ],
      { kind: "call" },
    ),
    tag(482, 120, "open"),
    arrow(
      [
        [views.right, 203],
        [commands.x, 203],
      ],
      { kind: "call" },
    ),
    tag(482, 190, "run"),
    // adapters
    part(adapters.x, 100, adapters.w, 120, "adapter", "`Greeter`", [
      "`load` reaches it",
      "as the runtime;",
      "an action's",
      "command as the",
      "connection",
    ]),
    part(adapters.x, 232, adapters.w, 58, "adapter", "`Views`", ["the hub, as an adapter"]),
    arrow(
      [
        [380, 290],
        [380, 306],
        [730, 306],
        [730, 290],
      ],
      { kind: "lookup", label: "`ctx.get(Greeter)`", at: [480, 306] },
    ),
    arrow(
      [
        [adapters.x, 200],
        [658, 200],
        [658, 332],
        [420, 332],
        [420, 290],
      ],
      { kind: "emit", label: "`GreetingsChanged`", at: [600, 332] },
    ),
    part(R.x, REGISTRY, R.w, 54, "registry", "Registry: view types by type name", [
      "`registry.viewType(type)`: the hub finds each type live, as fragments come and go",
    ]),
    // the server part, dimmed: the hub never reaches it
    backdrop(),
    arrow(
      [
        [R.right, 150],
        [S.x, 150],
      ],
      { kind: "rpc", dim: true },
    ),
    arrow(
      [
        [S.x, 196],
        [R.right, 196],
      ],
      { kind: "emit", dim: true },
    ),
    // the detail: who a view object is for
    note(R.x, 440, ["Who sees a view object: the `ViewRef` it is opened with decides."], {
      size: 12.5,
    }),
    part(views.x, 456, views.w, 82, "view", "Shared", [
      "`{ id, type }`",
      "one per runtime:",
      "hello, notes",
    ]),
    part(commands.x, 456, commands.w, 82, "view", "Per member", [
      "`params.user`",
      "only their",
      "connections",
    ]),
    part(adapters.x, 456, adapters.w, 82, "view", "Per connection", [
      "`ViewRef.of`,",
      "`client`: the",
      "explorer's window",
    ]),
    note(C.x, 574, [
      "The view hub keeps every open view object in the app runtime and serves it as one A2UI surface to each connection that may see it; the page holds no UI state of its own.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "05-views",
    W,
    h,
    "The views column zoomed: the view hub, its view objects and the connections it serves",
    "The app runtime's views column, in the five lanes. Three clients, two tabs of a page and an AI agent, each hold one connection through the edge, which checks the token and admits a runtime connection; all three reach the view hub over A2UI. The hub serves each connection the view objects it may see; a view object (hello: its data and fields) is made of a view type (viewType), which the hub finds in the registry by type name. In the commands column, ShowHello opens the view with Views.open, and an action of the object runs the Greet command. The object's load reaches the Greeter adapter by ctx.get as the runtime; a command run by an action acts as the connection. The adapter announces GreetingsChanged, and the views that declare it reload. The server part and the host are dimmed: views never reach them except through adapters. Under the lanes, three kinds of view object: shared, one per runtime (hello, notes); one member's, opened with params.user and seen only by that member's connections; one connection's, opened with ViewRef.of and client, such as the explorer's window of rows.",
    content,
  );
}

// ---- 05-a2ui-exchange: one surface, step by step ------------------------------------------------

{
  const h = 640;
  // the rows of the sequence, top to bottom
  const y = [128, 168, 214, 256, 300, 346, 390, 436, 482];
  const content = [
    lanes(h, {
      focus: ["clients", "edge", "runtime", "server"],
      subtitles: {
        clients: "tab 1 acts, tab 2 sees",
        edge: "passes frames",
        runtime: "hub · command · adapter",
        server: "hello's server part",
        host: "not involved",
      },
    }),
    part(C.x, 100, C.w, 300, "client", "Page, tab 1", [
      "`ClientStub`",
      "holds the surface:",
      "components, data",
      "model, profile",
    ]),
    part(C.x, 420, C.w, 90, "client", "Page, tab 2", ["the same object,", "another connection"]),
    part(E.x, 100, E.w, 410, "edge", "Edge", [], {
      dim: true,
    }),
    part(views.x, 100, views.w, 410, "view", "View hub", [
      "object `hello`",
      "type `Hello`",
      "",
      "fields: `name`",
      "data: `labels`,",
      "`message`, `count`",
    ]),
    part(commands.x, 280, commands.w, 70, "command", "`Greet`", ["as tab 1's caller"]),
    part(adapters.x, 280, adapters.w, 120, "adapter", "`Greeter`", [
      "`forward(...)`:",
      "the gateway",
    ]),
    part(S.x, 280, S.w, 120, "server", "Server part", [
      "`greet`: counts,",
      "`state.put`, then",
      "`emit(changed(`",
      "`GreetingsChanged))`",
    ]),
    backdrop({ server: false }),
    // 1 hello
    arrow(
      [
        [C.right, y[0]],
        [views.x, y[0]],
      ],
      { kind: "a2ui", both: false },
    ),
    tag(250, y[0] + 20, "`hello`"),
    badge(1, 172, y[0], "a2ui"),
    // 2 createSurface, updateComponents, updateDataModel /
    arrow(
      [
        [views.x, y[1]],
        [C.right, y[1]],
      ],
      { kind: "a2ui", both: false },
    ),
    tag(250, y[1] + 22, ["`createSurface`", "`updateComponents`", '`updateDataModel "/"`']),
    badge(2, 306, y[1], "a2ui"),
    // 3 setData /name
    arrow(
      [
        [C.right, y[2] + 20],
        [views.x, y[2] + 20],
      ],
      { kind: "a2ui", both: false },
    ),
    tag(250, y[2] + 40, ["`setData`", "`/name`"]),
    badge(3, 172, y[2] + 20, "a2ui"),
    // 3 echo to tab 2
    arrow(
      [
        [views.x + 20, 300],
        [views.x + 20, 446],
        [C.right, 446],
      ],
      { kind: "a2ui", both: false },
    ),
    tag(250, 430, ["`updateDataModel /name`"]),
    // 4 action greet
    arrow(
      [
        [C.right, y[4] + 40],
        [views.x, y[4] + 40],
      ],
      { kind: "a2ui", both: false },
    ),
    tag(250, y[4] + 34, "`action greet`"),
    badge(4, 172, y[4] + 40, "a2ui"),
    // 5 the action runs Greet
    arrow(
      [
        [views.right, 315],
        [commands.x, 315],
      ],
      { kind: "call" },
    ),
    badge(5, 482, 300, "call"),
    // 6 the command reaches Greeter
    arrow(
      [
        [commands.right, 315],
        [adapters.x, 315],
      ],
      { kind: "lookup" },
    ),
    badge(6, 658, 300, "lookup"),
    // 7 RPC as the caller
    arrow(
      [
        [R.right, 315],
        [S.x, 315],
      ],
      { kind: "rpc" },
    ),
    badge(7, 838, 300, "rpc"),
    // 8 the change back, republished
    arrow(
      [
        [S.x, 380],
        [R.right, 380],
      ],
      { kind: "emit" },
    ),
    badge(8, 838, 394, "emit"),
    arrow(
      [
        [adapters.x, 390],
        [views.right, 390],
      ],
      { kind: "emit" },
    ),
    tag(570, 384, "`on: [GreetingsChanged]`"),
    // 9 reload, updates to every connection
    arrow(
      [
        [views.x, 480],
        [C.right, 480],
      ],
      { kind: "a2ui", both: false },
    ),
    arrow(
      [
        [views.x, 376],
        [C.right, 376],
      ],
      { kind: "a2ui", both: false },
    ),
    badge(9, 306, 376, "a2ui"),
    tag(250, 466, "`/message`, `/count`"),
    badge(9, 306, 480, "a2ui"),
    note(views.x + 4, 470, ["`load` again,", "as the runtime"]),
    note(C.x, 548, [
      "1 a connection says `hello`;  2 the hub opens each object it may see;  3 a typed name is a field write, echoed to the other connections;",
      "4 Greet is an action;  5 it runs the command as tab 1's caller;  6 the command gets the adapter;  7 the adapter calls the server part as that caller;",
      "8 the server part announces the change, which the runtime half republishes;  9 the hub reloads the object and sends what changed to every connection.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "05-a2ui-exchange",
    W,
    h,
    "One A2UI surface, step by step: opened, a field written, an action run, the object reloaded",
    "Numbered steps across the lanes, for hello's view. 1: tab 1's connection sends hello. 2: the view hub answers with createSurface, updateComponents and updateDataModel at the root, for every object the connection may see. 3: typing a name sends setData for the field /name; the hub echoes updateDataModel /name to tab 2, another connection on the same object. 4: pressing Greet sends the action greet. 5: the action runs the Greet command as tab 1's caller. 6: the command gets the Greeter adapter. 7: the adapter calls the server part over RPC as that caller; the server part counts the greeting and stores it. 8: the server part emits the change GreetingsChanged; the runtime half republishes it to the views whose type lists it in on. 9: the hub runs the object's load again, as the runtime, and sends the new message and count to every connection.",
    content,
  );
}

// ---- 05-change-reload: a change token to every view that declares it ---------------------------

{
  const h = 520;
  const content = [
    lanes(h, {
      focus: ["clients", "runtime", "server"],
      subtitles: {
        clients: "every subscriber",
        edge: "passes frames",
        runtime: "`reloadOn(workspace, id)`",
        server: "`ctx.emit(changed(...))`",
        host: "a Workflow step",
      },
    }),
    part(C.x, 100, C.w, 80, "client", "Page", ["new `/count`"]),
    part(C.x, 210, C.w, 80, "client", "AI agent", ["new `/count`"]),
    part(E.x, 100, E.w, 300, "edge", "Edge", [], { dim: true }),
    part(views.x, 100, views.w, 82, "view", "`hello`", ["`on: [Greetings`", "`Changed]`: reload"]),
    part(views.x, 194, views.w, 96, "view", "Another view", [
      "of any fragment",
      "that lists the",
      "same token",
    ]),
    part(commands.x, 100, commands.w, 190, "command", "Commands", [], {
      dim: true,
    }),
    part(adapters.x, 100, adapters.w, 120, "runtime", "Runtime half", [
      "hears its server",
      "part's events;",
      "a change token",
      "is republished",
    ]),
    part(adapters.x, 232, adapters.w, 58, "adapter", "An adapter", ["may announce one too"]),
    part(R.x, REGISTRY, R.w, 54, "registry", "Registry: each view type's `on`, as change ids", [
      "`on: [GreetingsChanged]` is kept as `org.statewalker.hello/greetings-changed`",
    ]),
    part(S.x, 100, S.w, 110, "server", "Server part", [
      "`greet` counts, then",
      "`emit(changed(`",
      "`GreetingsChanged, {...}))`",
    ]),
    part(S.x + 20, 224, S.w - 20, 54, "storage", "Storage", ["`count`, `last`"], { dim: true }),
    part(H.x, 100, H.w, 110, "workflow", "greet-later", ["its step calls", "`server.greet`"]),
    arrow(
      [
        [H.x, 160],
        [S.right, 160],
      ],
      { kind: "workflow" },
    ),
    badge(1, 1092, 140, "workflow"),
    arrow(
      [
        [S.x, 150],
        [R.right, 150],
      ],
      { kind: "emit" },
    ),
    badge(2, 838, 136, "emit"),
    arrow(
      [
        [adapters.x, 140],
        [views.right, 140],
      ],
      { kind: "emit" },
    ),
    badge(3, 482, 128, "emit"),
    arrow(
      [
        [658, 140],
        [658, 240],
        [views.right, 240],
      ],
      { kind: "emit" },
    ),
    arrow(
      [
        [380, 290],
        [380, 306],
        [730, 306],
        [730, 290],
      ],
      { kind: "lookup", label: "`load`: `ctx.get(Greeter)`", at: [500, 306] },
    ),
    badge(4, 380, 330, "lookup"),
    arrow(
      [
        [views.x, 140],
        [E.right, 140],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [views.x, 250],
        [E.right, 250],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [E.x, 140],
        [C.right, 140],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [E.x, 250],
        [C.right, 250],
      ],
      { kind: "a2ui" },
    ),
    badge(5, 307, 196, "a2ui"),
    note(C.x, 440, [
      "1 a command, or a Workflow's step, calls the server part;  2 it emits a change token, which the runtime half hears;",
      "3 the runtime half republishes it: every open view object whose type lists it in `on` reloads (`Views.reload`);",
      "4 `load` reads through adapters again, as the runtime;  5 the hub sends each connection only the values that changed.",
      "The server part names no view, and no command calls `Views.reload` by hand.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "05-change-reload",
    W,
    h,
    "A change token from the server part to every view that declares it",
    "Numbered steps. 1: a Workflow's step (or a command, through the adapter) calls the server part's greet. 2: the server part counts the greeting and emits the change token GreetingsChanged; the fragment's runtime half hears it. 3: the runtime half republishes it: every open view object whose type lists the token in on reloads, hello's and any other fragment's view that lists the same token; an adapter may announce a change the same way. The registry keeps each view type's on as change ids. 4: each object's load reads through its adapters again, as the runtime. 5: the view hub sends each connection, page or AI agent, only the values that changed. The server part names no view, and no command reloads a view by hand. The commands column and the edge are dimmed: they take no part.",
    content,
  );
}

// ---- 06-client-half: the clients lane zoomed ---------------------------------------------------

{
  const h = 760;
  const content = [
    lanes(h, {
      focus: ["clients", "edge", "runtime", "host"],
      subtitles: {
        clients: "the page, zoomed",
        edge: "one socket",
        runtime: "views stay here",
        server: "not reached",
        host: "the page's files",
      },
    }),
    // the page, top to bottom
    part(C.x, 100, C.w, 80, "client", "Page", ["`startPage`:", "Dockview, tabs,", "zones"]),
    part(C.x, 192, C.w, 66, "client", "`ClientStub`", ["the surfaces'", "state"]),
    part(C.x, 270, C.w, 80, "client", "Surfaces", ["`ViewsSurface`", "over web_core,", "strict"]),
    part(C.x, 362, C.w, 118, "client", "Registry", [
      "A2UI basics (10)",
      "the page's own:",
      "`Heading`,",
      "`Workbench`, ...",
      "and the halves'",
    ]),
    part(
      C.x,
      494,
      C.w,
      82,
      "client",
      "notes",
      ["`client.tsx`:", "`component(`", '`"NoteEditor")`'],
      {
        dashed: true,
      },
    ),
    part(
      C.x,
      588,
      C.w,
      104,
      "client",
      "markdown",
      ["`client.ts`:", "`define(...)`;", "`contributes`:", "`Outline`"],
      { dashed: true },
    ),
    arrow(
      [
        [C.cx, 180],
        [C.cx, 192],
      ],
      { kind: "plain" },
    ),
    arrow(
      [
        [C.cx, 258],
        [C.cx, 270],
      ],
      { kind: "plain" },
    ),
    arrow(
      [
        [C.cx, 350],
        [C.cx, 362],
      ],
      { kind: "plain" },
    ),
    arrow(
      [
        [C.x + 20, 494],
        [C.x + 20, 480],
      ],
      { kind: "plain" },
    ),
    tag(C.x + 92, 490, "`activate`"),
    // the edge and the runtime
    part(E.x, 100, E.w, 400, "edge", "Edge", ["checks the", "page's", "token"]),
    arrow(
      [
        [C.right, 224],
        [E.x, 224],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [E.right, 150],
        [views.x, 150],
      ],
      { kind: "a2ui" },
    ),
    tag(240, 210, "A2UI"),
    part(views.x, 100, views.w, 190, "view", "View hub", [
      "notes' view:",
      "`{ component:`",
      '`"NoteEditor" }`',
      "among A2UI",
      "basics",
    ]),
    part(commands.x, 100, commands.w, 190, "command", "Commands", [
      "`OutlineOf`, run",
      "by the client",
      "adapter",
      "`proxyCommand`",
    ]),
    part(
      adapters.x,
      100,
      adapters.w,
      120,
      "adapter",
      "Adapters",
      ["`Outline` on the", "runtime's resources"],
      {
        dim: true,
      },
    ),
    part(R.x, REGISTRY, R.w, 54, "registry", "Registry: the client halves", [
      "`clientModules()`: the attach snapshot lists each one as `fragments/<id>.js`",
    ]),
    arrow(
      [
        [C.right, 632],
        [E.cx, 632],
        [E.cx, 520],
        [commands.cx, 520],
        [commands.cx, 290],
      ],
      { kind: "http", label: "`run(OutlineOf)`", at: [480, 520] },
    ),
    arrow(
      [
        [R.cx, REGISTRY + 54],
        [R.cx, 440],
        [C.right + 40, 440],
        [C.right + 40, 380],
        [C.right, 380],
      ],
      { kind: "http", label: "attach: the client halves", at: [600, 440] },
    ),
    backdrop({ host: false }),
    // the host: the page's files, one build per application
    part(H.x, 100, H.w, 110, "workflow", "Workflows", [], { dim: true }),
    part(H.x, 224, H.w, 54, "registry", "Catalog", [], { dim: true }),
    part(H.x, 304, H.w, 72, "archive", "Archive store", [], { dim: true }),
    part(H.x, 420, H.w, 156, "archive", "Page files", [
      "one build per",
      "application:",
      "`app.js`, shared",
      "`chunks/` (React,",
      "core.ui.view-shadcn),",
      "`fragments/<id>.js`,",
      "`app.css`",
    ]),
    arrow(
      [
        [H.cx, 576],
        [H.cx, 712],
        [C.cx, 712],
        [C.cx, 684],
      ],
      { kind: "load", label: "`import(fragments/<id>.js)`", at: [700, 712] },
    ),
    note(C.x, 742, [
      "A client half runs in the page, in the page's React; its components draw parts of a view object's surface. The view object, its data and its actions stay in the app runtime.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "06-client-half",
    W,
    h,
    "The clients lane zoomed: the page, its surfaces, its component registry and the fragments' client halves",
    "The clients lane, zoomed, top to bottom: the page (startPage, its Dockview tabs and zones); the ClientStub holding the state of its surfaces; the surfaces drawn by ViewsSurface over @a2ui/web_core with strict validation; the component registry, with the ten A2UI basics, the page's own components (Heading, Workbench and others) and those the client halves add; two client halves, dashed because they are optional: notes' client.tsx registers the React component NoteEditor, markdown's client.ts defines its editor as a DOM component and contributes the client adapter Outline. The page reaches the view hub in the app runtime over A2UI through the edge; notes' view names NoteEditor among the A2UI basics. The attach snapshot lists the client halves (clientModules). Markdown's client adapter runs the command OutlineOf through the edge (proxyCommand). In the host lane, the page's files: one build per application, app.js, shared chunks with React and core.ui.view-shadcn, one file per client half and app.css; the page imports each client half from there. The server parts are not reached from the page.",
    content,
  );
}
