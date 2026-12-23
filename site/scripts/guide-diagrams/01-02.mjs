// The fragment guide's diagrams for pages 01 (architecture) and 02 (the server part):
// 01-request-walkthrough.svg (one click on Greet and one agent's call, as numbered steps across the
// lanes), 02-server-part.svg (the server lane zoomed: instance, storage, keyed instances, its
// context, reserved methods, the supervisor), 02-keyed-instances.svg (fsm-process: one keyed
// instance per run), 02-workflow.svg (greet-later: started as a job, a sleep, a step calling
// server.greet) and 02-placement.svg (where a server part runs). Each keeps the places of
// l0-l1.mjs (PLACES) and dims what is out of its focus.

import {
  arrow,
  badge,
  inner,
  lanes,
  line,
  MUTED,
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

/** A white panel under the lanes, for a sequence's captions. */
const panel = (y, h, title) =>
  `<rect x="20" y="${y}" width="${W - 40}" height="${h}" rx="12" fill="#ffffff" stroke="#d4d8de"/>` +
  line(40, y + 24, title, { size: 13.5, weight: 700 });

/** A caption of a numbered step: its badge and its text. */
const step = (n, kind, x, y, text) => badge(n, x + 9, y - 4, kind) + line(x + 26, y, text);

/** The L0 parts outside a diagram's focus, dimmed in their places. */
const dimClients = () =>
  part(C.x, 100, C.w, 80, "client", "Page", ["a browser tab"], { dim: true }) +
  part(C.x, 210, C.w, 80, "client", "AI agent · MCP", ["commands as tools"], { dim: true }) +
  part(C.x, 320, C.w, 80, "client", "Program", ["JSON API, HTTP"], { dim: true });
const dimEdge = () =>
  part(E.x, 100, E.w, 300, "edge", "Edge", ["checks the", "caller's", "token"], { dim: true });
const dimHost = ({ workflows = true } = {}) =>
  (workflows
    ? part(H.x, 100, H.w, 110, "workflow", "Workflows", ["run by the host's", "engine"], {
        dim: true,
      })
    : "") +
  part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["fragments on offer"], {
    dim: true,
  }) +
  part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", ["fragments' code", "by hash"], {
    dim: true,
  });
const registry = (dim, text = "contributions by typed token, on the workspace tree") =>
  part(R.x, PLACES.registry, R.w, 54, "registry", "Registry", [text], { dim });
/** The L0 change route: an adapter's typed change to the views that list it. */
const changeRoute = (label, dim = false) =>
  arrow(
    [
      [adapters.x, 200],
      [658, 200],
      [658, 332],
      [420, 332],
      [420, 290],
    ],
    { kind: "emit", label, at: [560, 332], dim },
  );

// ---- 01: one request, end to end ---------------------------------------------------------------

{
  const h = 660;
  const content = [
    lanes(h, {
      focus: ["clients", "edge", "runtime", "server"],
      subtitles: {
        clients: "a person · an agent",
        edge: "token checked",
        runtime: "hello's runtime half",
        server: "hello's server part",
        host: "not used here",
      },
    }),
    // clients
    part(C.x, 100, C.w, 80, "client", "Page", ["the Hello view", "Greet clicked"]),
    part(C.x, 210, C.w, 80, "client", "AI agent · MCP", ["`tools/call`", "`…_hello__greet`"]),
    part(C.x, 320, C.w, 80, "client", "Program", ["JSON API, HTTP"], { dim: true }),
    // the edge
    part(E.x, 100, E.w, 300, "edge", "Edge", [
      "checks the",
      "Biscuit",
      "token,",
      "routes to",
      "the app",
      "runtime",
    ]),
    // the runtime half
    part(views.x, 100, views.w, 190, "view", "Hello view", [
      "action `greet` runs",
      "the command Greet",
      "reloads on",
      "`GreetingsChanged`",
      "`load`: `greetings()`",
      "count shown",
    ]),
    part(commands.x, 100, commands.w, 190, "command", "Command Greet", [
      "checks `{ name }`",
      "`ctx.get(Greeter)`",
      "`.greet(who)`",
      "checks the output",
      "answers",
      "`{message, count}`",
    ]),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Greeter", [
      '`forward("greet",`',
      "`  …)`: the gateway",
      "acts as the caller",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", ["not used here"], {
      dim: true,
    }),
    registry(false, "`Greeter`, `Greet`, the Hello view type: found by typed token"),
    // the server part
    part(S.x, 100, S.w, 110, "server", "hello's server part", [
      "`greet({ state, emit }, name)`",
      "count + 1, the last name",
      "`emit(changed(…))`",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "`ctx.state`", ["count · last"]),
    part(S.x + 20, PLACES.keyed, S.w - 26, 72, "keyed", "Keyed instances", ["none in hello"], {
      dim: true,
    }),
    dimHost(),
    // 1: the action, through the edge
    arrow(
      [
        [C.right, 140],
        [E.x, 140],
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
    badge(1, 187, 124, "a2ui"),
    // 2: the action runs the command
    arrow(
      [
        [views.right, 160],
        [commands.x, 160],
      ],
      { kind: "call" },
    ),
    badge(2, 482, 146, "call"),
    // 3: the command gets the adapter
    arrow(
      [
        [commands.right, 160],
        [adapters.x, 160],
      ],
      { kind: "lookup" },
    ),
    badge(3, 658, 146, "lookup"),
    // 4: RPC to the server part, as the caller
    arrow(
      [
        [R.right, 150],
        [S.x, 150],
      ],
      { kind: "rpc" },
    ),
    badge(4, 837, 134, "rpc"),
    // 5: storage
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    badge(5, S.cx + 30, 217, "call"),
    // 6: the change announced
    arrow(
      [
        [S.x, 196],
        [R.right, 196],
      ],
      { kind: "emit" },
    ),
    badge(6, 837, 182, "emit"),
    // 7: the change to the views that list it
    changeRoute("`GreetingsChanged`"),
    badge(7, 658, 262, "emit"),
    // 8: the view reloads through the adapter
    arrow(
      [
        [380, 290],
        [380, 306],
        [730, 306],
        [730, 290],
      ],
      { kind: "lookup", label: "`load`: `greetings()`", at: [520, 306] },
    ),
    badge(8, 366, 300, "lookup"),
    // 9: the difference, to every subscriber
    badge(9, 302, 172, "a2ui"),
    // a-c: an agent's call
    arrow(
      [
        [C.right, 250],
        [E.x, 250],
      ],
      { kind: "http" },
    ),
    badge("a", 187, 236, "http"),
    arrow(
      [
        [E.cx, 100],
        [E.cx, 86],
        [commands.cx, 86],
        [commands.cx, 100],
      ],
      { kind: "http", label: "MCP `tools/call`: runs Greet", at: [415, 86] },
    ),
    badge("b", 540, 86, "http"),
    arrow(
      [
        [E.x, 274],
        [C.right, 274],
      ],
      { kind: "http" },
    ),
    badge("c", 187, 290, "http"),
    // the captions
    panel(426, 214, "One click on Greet (1 to 9), and an agent's call (a to c), which joins at 3"),
    step(
      1,
      "a2ui",
      40,
      476,
      "The page sends the action `greet` (A2UI) through the edge to the view hub.",
    ),
    step(
      2,
      "call",
      40,
      502,
      "The view's action runs the command: `ctx.command(Greet).settle({ name })`.",
    ),
    step(
      3,
      "lookup",
      40,
      528,
      "The runtime checks the input; the handler gets the adapter: `ctx.get(Greeter)`.",
    ),
    step(
      4,
      "rpc",
      40,
      554,
      "The gateway forwards `greet(who)` to the server part over RPC, as the caller.",
    ),
    step(
      5,
      "call",
      40,
      580,
      'The server part counts in its own storage: `state.put("count", count)`.',
    ),
    step(
      6,
      "emit",
      40,
      606,
      "It announces `changed(GreetingsChanged, …)` and answers the new count.",
    ),
    step(
      7,
      "emit",
      660,
      476,
      "The runtime half republishes the change to the views whose `on` lists it.",
    ),
    step(
      8,
      "lookup",
      660,
      502,
      "The Hello view reloads: `load` reads `ctx.get(Greeter).greetings()`.",
    ),
    step(9, "a2ui", 660, 528, "The view hub sends every subscriber the difference, as A2UI."),
    step(
      "a",
      "http",
      660,
      554,
      "An agent calls the tool `org_statewalker_hello__greet` with its token.",
    ),
    step(
      "b",
      "http",
      660,
      580,
      "The edge hands it to the runtime, which runs Greet: steps 3 to 9.",
    ),
    step(
      "c",
      "http",
      660,
      606,
      "The agent gets the tool result `{ message, count }`, or `isError`.",
    ),
  ].join("");
  writeSvg(
    OUT,
    "01-request-walkthrough",
    W,
    h,
    "One request end to end: a person clicks Greet, an agent calls greet over MCP",
    "The canonical lanes, with numbered steps. 1: the page sends the Hello view's action greet as A2UI through the edge to the view hub. 2: the view's action runs the command Greet. 3: the runtime checks the input and the handler gets the Greeter adapter from the registry by token. 4: the Greeter gateway forwards greet to hello's server part over RPC, as the caller. 5: the server part counts the greeting in its key-value storage. 6: it announces the typed change GreetingsChanged and answers the count. 7: the runtime half republishes the change to the views that list it. 8: the Hello view reloads through the Greeter adapter. 9: the view hub sends every subscriber the difference as A2UI. An agent's call: a, it calls the MCP tool org_statewalker_hello__greet with its token; b, the edge hands it to the runtime, which runs the same command Greet, steps 3 to 9; c, the agent gets the tool result, or an error result. Host services are not used.",
    content,
  );
}

// ---- 02: the server part, zoomed --------------------------------------------------------------

{
  const h = 780;
  const content = [
    lanes(h, {
      focus: ["server", "host"],
      subtitles: {
        runtime: "its runtime half",
        server: "one per runtime and fragment",
        host: "Workflows, its code",
      },
    }),
    dimClients(),
    dimEdge(),
    part(views.x, 100, views.w, 190, "view", "Views", ["use adapters only"], { dim: true }),
    part(commands.x, 100, commands.w, 190, "command", "Commands", ["use adapters only"], {
      dim: true,
    }),
    part(
      adapters.x,
      100,
      adapters.w,
      120,
      "adapter",
      "Gateway",
      ["`forward(...)`", "as the caller"],
      {
        dim: true,
      },
    ),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", ["never call it"], {
      dim: true,
    }),
    registry(true),
    note(R.x + 4, 450, [
      "The runtime half reaches its server part only through its gateway, and",
      "imports `server.ts` with `import type` only: the host pairs the two halves.",
      "Arguments and results are cloned: plain data, no functions.",
    ]),
    // the server part
    part(S.x, 100, S.w, 110, "server", "Fragment instance", [
      "`<user>/<name>/<fragment>`",
      "`defineServer(methods)`",
      "caches while awake",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "`ctx.state` · `ctx.storage`", [
      "key-value; SQLite tables",
    ]),
    part(S.x + 20, PLACES.keyed, S.w - 26, 72, "keyed", "Keyed instances", [
      "`ctx.instances.get(key)`",
      "`<…>/<fragment>:<key>`",
    ]),
    part(S.x, 400, S.w, 176, "server", "`ctx`: what a method gets", [
      "`state` · `storage` · `files` · `watch`",
      "`envelope` · `access.check`",
      "`emit` · `ask`: its runtime",
      "`alarm.set(at)` · `key`",
      "`instances` (`instancesOf`)",
      "`jobs.start` · `workflows`",
      "`loader` · `objects`: declared",
    ]),
    part(S.x, 590, S.w, 72, "server", "Reserved methods", [
      "`alarm` · `fetch`",
      "`export` · `import`",
    ]),
    part(S.x, 676, S.w, 66, "server", "`FragmentDO` supervisor", ["its code, in a facet"], {
      dashed: true,
    }),
    // host services
    part(H.x, 100, H.w, 110, "workflow", "Workflows", [
      "declared in",
      "`defineServer`;",
      "steps call back",
    ]),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["fragments on offer"], {
      dim: true,
    }),
    part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", ["fragments' code", "by hash"]),
    // arrows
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
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    arrow(
      [
        [S.x + 8, 210],
        [S.x + 8, 340],
        [S.x + 20, 340],
      ],
      { kind: "rpc" },
    ),
    arrow(
      [
        [S.right, 150],
        [H.x, 150],
      ],
      { kind: "workflow" },
    ),
    tag(1092, 128, "jobs"),
    arrow(
      [
        [H.x + 30, PLACES.archive + 72],
        [H.x + 30, 709],
        [S.right, 709],
      ],
      { kind: "load", label: "`./server`", at: [H.x + 30, 560] },
    ),
  ].join("");
  writeSvg(
    OUT,
    "02-server-part",
    W,
    h,
    "The server part, zoomed: its instance, storage, keyed instances, context and reserved methods",
    "The server parts lane in detail; the other lanes are dimmed in their places. The fragment instance, named <user>/<name>/<fragment>, runs the methods of defineServer and keeps caches while it is awake. Under it: its storage, ctx.state and ctx.storage (its declared stored state and SQLite tables of its own), and its keyed instances, reached with ctx.instances.get(key). Below: what each method gets as ctx (state, storage, files, watch; the envelope and access.check; emit and ask towards its runtime; alarm.set and key; instances; jobs.start and workflows; the declared loader and objects), the reserved methods alarm, fetch, export and import, and the FragmentDO supervisor, which runs the code of a fragment loaded at run time in a facet. Its gateway in the runtime calls it over RPC as the caller and hears its events; it starts Workflows in the host lane; its code, the ./server entry, loads from the archive store. A note says the runtime half reaches its server part only through its gateway and imports server.ts as a type only.",
    content,
  );
}

// ---- 02: keyed instances (fsm-process) ---------------------------------------------------------

{
  const h = 640;
  const content = [
    lanes(h, {
      focus: ["runtime", "server"],
      subtitles: {
        runtime: "fsm-process's runtime half",
        server: "a main instance, one per run",
      },
    }),
    dimClients(),
    dimEdge(),
    part(views.x, 100, views.w, 190, "view", "Runs views", [
      "the runs list",
      "one view per run",
      "reload when the",
      "runs moved",
    ]),
    part(commands.x, 100, commands.w, 190, "command", "Commands", [
      "`StartRun`",
      "`AnswerRequest`",
      "`CancelRun` …",
      "through its link",
    ]),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Engine link", [
      "calls the main",
      "instance only,",
      "naming the caller",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", ["never reach a run"], {
      dim: true,
    }),
    registry(true),
    // the server part
    part(S.x, 100, S.w, 110, "server", "Main instance", [
      "run directory, library",
      "key registry (the platform's)",
      "`placeRun(ctx, run)`",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Its storage", ["run index, library"]),
    part(S.x + 20, PLACES.keyed, S.w - 26, 72, "keyed", "Run `r1`", [
      "`…/fsm-process:r1`",
      "its engine, its alarm",
    ]),
    part(S.x + 20, 392, S.w - 26, 72, "keyed", "Run `r2`", [
      "`…/fsm-process:r2`",
      "its own storage",
    ]),
    part(S.x + 20, 480, S.w - 26, 56, "keyed", "Run …", ["one per run"], { dashed: true }),
    note(S.x, 566, [
      "A run's alarm calls `alarm` there,",
      "with `ctx.key`; it emits a change.",
      "`instances.delete(key)` purges one.",
    ]),
    dimHost(),
    // arrows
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
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    arrow(
      [
        [S.x + 8, 210],
        [S.x + 8, 340],
        [S.x + 20, 340],
      ],
      { kind: "rpc" },
    ),
    arrow(
      [
        [S.x + 8, 340],
        [S.x + 8, 428],
        [S.x + 20, 428],
      ],
      { kind: "rpc" },
    ),
    tag(S.x + 26, 290, "`runInstance(ctx, run)`", "start"),
    changeRoute("runs moved"),
  ].join("");
  writeSvg(
    OUT,
    "02-keyed-instances",
    W,
    h,
    "Keyed instances: the fsm-process fragment keeps one Durable Object per run",
    "fsm-process in the canonical lanes; clients, edge and host are dimmed. In the app runtime, its runs views, its commands (StartRun, AnswerRequest, CancelRun) and its link to the engine, which calls only the main instance over RPC, naming the caller. In the server parts lane, the main instance keeps the run directory, the library and the platform's key registry, with its storage under it; it places each run in a keyed instance of its own (runInstance(ctx, run), typed with instancesOf), shown as run r1, run r2 and more, each named <…>/fsm-process:<run>, each with its own engine, storage and alarm. A note says that a run's alarm calls the method alarm in that instance with ctx.key, which emits RUNS_MOVED so the runtime half reloads its views, and that ctx.instances.delete(key) purges one.",
    content,
  );
}

// ---- 02: a Workflow (hello's greet-later) ------------------------------------------------------

{
  const h = 980;
  const content = [
    lanes(h, {
      focus: ["runtime", "server", "host"],
      subtitles: {
        runtime: "hello's runtime half",
        server: "hello's server part",
        host: "the host's engine",
      },
    }),
    dimClients(),
    dimEdge(),
    part(views.x, 100, views.w, 120, "view", "Hello view", [
      "action `greetLater`",
      "reloads on",
      "`GreetingsChanged`",
    ]),
    part(views.x, 232, views.w, 58, "other", "Jobs view", ["system.jobs"]),
    part(commands.x, 100, commands.w, 190, "command", "Greet later", [
      "`ctx.get(Greeter)`",
      "`.greetLater(title,`",
      "`  params)`",
      "answers `{ job }`",
      "at once",
    ]),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Greeter", [
      "`forward(…,`",
      '`  "greetLater")`',
      "as the caller",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", [""], { dim: true }),
    registry(true),
    part(S.x, 100, S.w, 110, "server", "hello's server part", [
      "`greetLater`: `jobs.start`",
      "`greet`: count + 1",
      "`greetingJob`: its status",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "`ctx.state`", ["count · job reports"]),
    part(
      S.x + 20,
      PLACES.keyed,
      S.w - 26,
      72,
      "keyed",
      "Keyed instances",
      ["none: Workflows are", "the main one's"],
      {
        dim: true,
      },
    ),
    // host services
    part(H.x, 100, H.w, 110, "workflow", "greet-later", [
      "`workflow(…)`",
      "run by the host's",
      "engine",
    ]),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["not used here"], { dim: true }),
    part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", ["not used here"], {
      dim: true,
    }),
    note(H.x, 392, "its steps:"),
    part(H.x, 400 + 8, H.w, 56, "workflow", "`step.sleep`", ['`("wait", ms)`']),
    part(H.x, 484, H.w, 72, "workflow", "`step.do`", ['`("greet", fn)`', "`server.greet`"]),
    part(H.x, 576, H.w, 50, "workflow", "returns", ["`{message,count}`"], { glyph: false }),
    arrow(
      [
        [H.cx, 464],
        [H.cx, 484],
      ],
      { kind: "plain" },
    ),
    arrow(
      [
        [H.cx, 556],
        [H.cx, 576],
      ],
      { kind: "plain" },
    ),
    note(H.x, 650, ["a restart resumes", "after its last step"]),
    badge(8, H.x + 9, 694, "workflow"),
    note(H.x + 24, 698, ["`job.log` ·"]),
    note(H.x, 716, ["`job.progress`"]),
    // 1: the action runs the command
    arrow(
      [
        [views.right, 160],
        [commands.x, 160],
      ],
      { kind: "call" },
    ),
    badge(1, 482, 146, "call"),
    // 2: the adapter
    arrow(
      [
        [commands.right, 160],
        [adapters.x, 160],
      ],
      { kind: "lookup" },
    ),
    badge(2, 658, 146, "lookup"),
    // 3: RPC as the caller
    arrow(
      [
        [R.right, 150],
        [S.x, 150],
      ],
      { kind: "rpc" },
    ),
    badge(3, 837, 134, "rpc"),
    // 4: the job started
    arrow(
      [
        [S.right, 150],
        [H.x, 150],
      ],
      { kind: "workflow" },
    ),
    badge(4, 1092, 134, "workflow"),
    // 5: the sleep
    badge(5, H.right - 42, 407, "workflow"),
    // 6: a step calls the server part back
    arrow(
      [
        [H.x, 520],
        [1092, 520],
        [1092, 190],
        [S.right, 190],
      ],
      { kind: "workflow" },
    ),
    badge(6, 1092, 350, "workflow"),
    // 7: the change
    arrow(
      [
        [S.x, 196],
        [R.right, 196],
      ],
      { kind: "emit" },
    ),
    badge(7, 837, 182, "emit"),
    changeRoute("`GreetingsChanged`"),
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    // the captions
    panel(752, 206, "Greet later: a job of the caller's (1 to 8)"),
    step(1, "call", 40, 802, "The view's action runs the command Greet later."),
    step(2, "lookup", 40, 828, "Its handler calls `ctx.get(Greeter).greetLater(title, params)`."),
    step(3, "rpc", 40, 854, "The gateway forwards it to the server part, as the caller."),
    step(
      4,
      "workflow",
      40,
      880,
      "`jobs.start(greetLater, …)` starts the Workflow; its id goes back at once.",
    ),
    step(
      5,
      "workflow",
      40,
      906,
      "The Workflow sleeps (`step.sleep`): no code runs, nothing is held.",
    ),
    step(
      6,
      "workflow",
      40,
      932,
      "Its step `greet` calls `server.greet(name)` on the main instance.",
    ),
    step(
      7,
      "emit",
      560,
      802,
      "`greet` counts and announces `GreetingsChanged`: the Hello view reloads.",
    ),
    step(8, "workflow", 560, 828, "The step's `job.log` and `job.progress` reach the Jobs view."),
    note(
      586,
      860,
      [
        "The app runtime records the job (who started it, its title) in its job index, so",
        "system.jobs lists, follows and cancels it. A host that restarts while it sleeps",
        "runs it again from its last completed step: the greeting is counted once.",
      ],
      { size: 12 },
    ),
  ].join("");
  writeSvg(
    OUT,
    "02-workflow",
    W,
    h,
    "A Workflow of the server part: hello's greet-later, started as a job",
    "Numbered steps in the canonical lanes. 1: the Hello view's action runs the command Greet later. 2: its handler calls greetLater on the Greeter adapter. 3: the gateway forwards it to hello's server part over RPC as the caller. 4: the server method calls ctx.jobs.start for the Workflow greet-later, run by the host's engine, and answers the job's id at once. 5: the Workflow sleeps with step.sleep. 6: its step greet calls server.greet on the main instance. 7: greet counts in ctx.state and announces GreetingsChanged, so the Hello view reloads. 8: the step's job.log and job.progress reach the Jobs view of system.jobs. The app runtime records the job in its job index; a host that restarts while the Workflow sleeps runs it again from its last completed step, so the greeting is counted once.",
    content,
  );
}

// ---- 02: placement ----------------------------------------------------------------------------

{
  const h = 690;
  const content = [
    lanes(h, {
      focus: ["runtime", "server", "host"],
      subtitles: {
        runtime: "the same gateway call",
        server: "three ways to place it",
        host: "its code, by hash",
      },
    }),
    dimClients(),
    dimEdge(),
    part(views.x, 100, views.w, 190, "view", "Views", ["use adapters only"], { dim: true }),
    part(commands.x, 100, commands.w, 190, "command", "Commands", ["use adapters only"], {
      dim: true,
    }),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Greeter", [
      "`forward(…)`",
      "the same call in",
      "every placement",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", [""], { dim: true }),
    registry(true),
    note(R.x + 4, 450, [
      "B runs the server part as a facet of the app runtime's own Durable Object",
      "(`AppRuntimeDO`): its own isolate and SQLite, on the runtime's machine.",
      "",
      "No fragment code may depend on where its server part runs: the gateway,",
      "the methods and their `ctx` are the same in A, B and C.",
    ]),
    // the three placements
    part(S.x, 100, S.w, 110, "server", "A · its own object", [
      "`FragmentDO` supervisor: alarm,",
      "envelope, key registry, purge",
      "facet: code `<id>@<hash>`",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Its storage", [
      "kept when the code changes",
    ]),
    part(S.x + 20, PLACES.keyed, S.w - 26, 72, "keyed", "Keyed instances", [
      "always objects of",
      "their own",
    ]),
    part(
      S.x,
      400,
      S.w,
      100,
      "server",
      "B · a runtime facet",
      ["of `AppRuntimeDO`: allowed", "one machine, about 0.3 ms", "a call on workerd"],
      { dashed: true },
    ),
    part(S.x, 516, S.w, 120, "server", "C · built in", [
      "`FragmentDO` over `FragmentCell`,",
      "code compiled into the host;",
      "on Cloudflare a Worker per",
      "fragment, service bindings",
    ]),
    part(H.x, 100, H.w, 110, "workflow", "Workflows", ["one generic class", "per host"], {
      dim: true,
    }),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["fragments on offer"], {
      dim: true,
    }),
    part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", ["archives by", "id and hash"]),
    // the same call to each placement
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
        [R.right, 170],
        [840, 170],
        [840, 446],
        [S.x, 446],
      ],
      { kind: "rpc" },
    ),
    arrow(
      [
        [R.right, 190],
        [848, 190],
        [848, 572],
        [S.x, 572],
      ],
      { kind: "rpc" },
    ),
    arrow(
      [
        [S.x + 8, 210],
        [S.x + 8, 340],
        [S.x + 20, 340],
      ],
      { kind: "rpc" },
    ),
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    // code loaded at run time into A and B ; C is compiled in
    arrow(
      [
        [H.x, 320],
        [1092, 320],
        [1092, 180],
        [S.right, 180],
      ],
      { kind: "load" },
    ),
    arrow(
      [
        [H.x, 360],
        [1094, 360],
        [1094, 446],
        [S.right, 446],
      ],
      { kind: "load" },
    ),
    tag(H.cx, 420, "`./server`"),
    note(H.x, 600, ["C loads nothing:", "its code is in the", "host's Worker"], { fill: MUTED }),
  ].join("");
  writeSvg(
    OUT,
    "02-placement",
    W,
    h,
    "Placement: where a fragment's server part runs",
    "The same gateway call from the Greeter adapter in the app runtime reaches the server part in three placements, drawn in the server parts lane. A, its own object, the default: a FragmentDO supervisor keeps the alarm, the envelope, the key registry and the purge, and runs the fragment's code, loaded by hash from the archive store, in a facet; its storage is kept when the code changes. B, a facet of the app runtime's own Durable Object, AppRuntimeDO, allowed: its own isolate and SQLite on the runtime's machine, about 0.3 ms a call on workerd; its code loads from the archive store too. C, for a fragment built into the application: FragmentDO over FragmentCell with the code compiled into the host, and on Cloudflare a Worker per fragment joined by service bindings. Keyed instances are always objects of their own. A note says no fragment code may depend on where its server part runs.",
    content,
  );
}
